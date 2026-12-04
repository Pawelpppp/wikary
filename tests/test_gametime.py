"""Czas gry (POST /api/gametime?game=wikary): mock + stub sendBeacon, nigdy produkcyjne API."""
import json
import re
import time
from datetime import datetime

from wikary import beacons, gametime_log, open_game, wait_scene

DEVICE_RE = re.compile(r"^[A-Za-z0-9-_]{1,64}$")


def _posts(page):
    return gametime_log(page)["posts"]


def _body(post):
    return json.loads(post["body"])


def _valid(body, min_dur=1):
    datetime.fromisoformat(body["session_start"].replace("Z", "+00:00"))
    datetime.fromisoformat(body["session_end"].replace("Z", "+00:00"))
    assert isinstance(body["duration_seconds"], int)
    assert min_dur <= body["duration_seconds"] <= 86400
    assert DEVICE_RE.match(body["device_id"])
    start = datetime.fromisoformat(body["session_start"].replace("Z", "+00:00"))
    end = datetime.fromisoformat(body["session_end"].replace("Z", "+00:00"))
    assert end >= start


def _hide(page):
    page.evaluate("""(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
    })()""")


def test_single_send_on_game_end(game):
    game.evaluate("__wikary.startScene('Nick', { result: 'over' })")
    assert wait_scene(game, "Nick", 5)
    game.wait_for_function("GameTime.sent === true", timeout=5000)
    time.sleep(0.15)
    posts = _posts(game)
    assert len(posts) == 1, posts
    assert "game=wikary" in posts[0]["url"] and "/api/gametime" in posts[0]["url"]
    headers = {k.lower(): v for k, v in posts[0]["headers"].items()}
    assert headers.get("content-type", "").startswith("text/plain")
    _valid(_body(posts[0]))
    assert beacons(game) == []


def test_single_send_on_visibility_hidden(game):
    _hide(game)
    game.wait_for_function("GameTime.sent === true", timeout=3000)
    b = beacons(game)
    assert len(b) == 1, b
    assert "game=wikary" in b[0]["url"] and "/api/gametime" in b[0]["url"]
    _valid(json.loads(b[0]["data"]))
    assert _posts(game) == []                   # wyjście idzie beaconem, nie fetchem


def test_no_double_send(game):
    game.evaluate("__wikary.startScene('Nick', { result: 'win' })")
    assert wait_scene(game, "Nick", 5)
    game.wait_for_function("GameTime.sent === true", timeout=5000)
    time.sleep(0.15)
    assert len(_posts(game)) == 1
    _hide(game)
    game.evaluate("window.dispatchEvent(new Event('pagehide'))")
    time.sleep(0.1)
    assert len(_posts(game)) == 1, "drugi fetch po schowaniu"
    assert beacons(game) == [], "beacon po już wysłanym końcu gry"


def test_skip_under_one_second(game):
    game.evaluate("GameTime.startSession(new Date()); GameTime.report('end')")
    time.sleep(0.1)
    assert game.evaluate("GameTime.sent") is True
    assert _posts(game) == []
    assert beacons(game) == []
    _hide(game)                                 # sesja już skonsumowana — też nic
    game.evaluate("window.dispatchEvent(new Event('pagehide'))")
    time.sleep(0.1)
    assert _posts(game) == []
    assert beacons(game) == []


def test_failure_is_silent(page, base_url):
    page.wikary_gametime["status"] = 404
    open_game(page, base_url)
    page.evaluate("__wikary.startScene('Nick', { result: 'over' })")
    assert wait_scene(page, "Nick", 5)
    page.wait_for_function("GameTime.sent === true", timeout=5000)
    time.sleep(0.15)
    assert len(_posts(page)) == 1
    # brak console.error / pageerror sprawdza conftest (404 hosta tablicy jest ignorowany)
