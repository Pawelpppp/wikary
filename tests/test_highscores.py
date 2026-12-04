"""Wspólna tablica wyników (GET/POST ?game=wikary): mock w Playwright, nigdy produkcyjne API."""
import json
import time

from wikary import (finish_game, leaderboard, open_game, scores_log, start_level, type_nick, wait_js,
                    wait_scene)


def scores_text(page):
    return page.evaluate("__wikary.game.scene.getScene('Scores').children.list.filter(o=>o.type==='Text').map(o=>o.text)")


def test_empty_scores_screen(game):
    game.keyboard.press("ArrowDown")
    game.keyboard.press("Enter")
    assert wait_scene(game, "Scores")
    wait_js(game, "!__wikary.game.scene.getScene('Scores').wait", 3)
    assert "BRAK WYNIKÓW" in " ".join(scores_text(game))
    assert scores_log(game)["gets"] and "game=wikary" in scores_log(game)["gets"][0]
    assert scores_log(game)["posts"] == []


def test_sanitize_and_nick_limit(game):
    assert game.evaluate("Leaderboard.sanitize('ks. kamil-ąę!@#')") == "KS KAMIL-ĄĘ"
    assert len(game.evaluate("Leaderboard.sanitize('ABCDEFGHIJKLMNOP')")) == 12


def test_pack_clamps_time_and_score(game):
    assert game.evaluate("Leaderboard.pack('ab', -5, 10)") == {"nick": "AB", "score": 0, "time_ms": 1000}
    assert game.evaluate("Leaderboard.pack('', 2000000, 999999999)") == {"nick": "KSIĄDZ", "score": 1000000, "time_ms": 86400000}


def test_sorting_and_limit_20(game):
    rows = [{"nick": "P" + str(i), "score": (i * 37) % 100, "time_ms": 1000 + (100 - i)} for i in range(25)]
    ranked = game.evaluate("(rows) => Leaderboard.parseList(rows)", rows)
    assert len(ranked) == 20
    keys = [(-e["score"], e["time_ms"]) for e in ranked]
    assert keys == sorted(keys)


def test_win_nick_posted_and_highlighted(game):
    start_level(game)
    game.evaluate("__wikary.GS.lives=3")
    finish_game(game)
    game.evaluate("__wikary.GS.score=1234; __wikary.GS.timeMs=45000")
    type_nick(game, "KS. TEST-1")
    game.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'ą',code:'KeyA',keyCode:65}))")
    time.sleep(0.3)
    game.keyboard.press("Enter")
    assert wait_scene(game, "Scores", 3)
    wait_js(game, "!__wikary.game.scene.getScene('Scores').wait", 3)
    posts = scores_log(game)["posts"]
    assert len(posts) == 1, posts
    assert "game=wikary" in posts[0]["url"]
    body = json.loads(posts[0]["body"])
    assert body["nick"] == "KS TEST-1Ą" and body["score"] == 1234 and body["time_ms"] == 45000, body
    assert "content-type" in {k.lower() for k in posts[0]["headers"]}
    assert game.evaluate("localStorage.getItem('wikary_last_nick')") == "KS TEST-1Ą"
    sc = game.evaluate("(()=>{const s=__wikary.game.scene.getScene('Scores'); return {hl:s.highlight, n:s.rows.length, nick:s.rows[s.highlight]&&s.rows[s.highlight].nick}})()")
    assert sc == {"hl": 0, "n": 1, "nick": "KS TEST-1Ą"}, sc
    assert any("KS TEST-1Ą" in t and "1234" in t and "00:45" in t for t in scores_text(game))


def test_top20_view_from_title(game):
    game.wikary_scores["rows"] = [
        {"nick": "GRACZ" + str(i).zfill(2), "score": 2000 - i * 10, "time_ms": 10000 + i * 1000, "created_at": "2026-12-04T15:00:00Z"}
        for i in range(20)
    ]
    game.keyboard.press("ArrowDown")
    game.keyboard.press("Enter")
    assert wait_scene(game, "Scores")
    wait_js(game, "(__wikary.game.scene.getScene('Scores').rows||[]).length===20", 3)
    lines = scores_text(game)
    assert any(l.startswith(" 1 GRACZ00") and "2000" in l for l in lines), lines
    assert any(l.startswith("20 GRACZ19") and "1810" in l for l in lines), lines
    assert game.evaluate("__wikary.game.scene.getScene('Scores').highlight") == -1
    assert scores_log(game)["posts"] == []


def test_timeout_shows_error_and_can_leave(game):
    game.evaluate("__wikary.CFG.leaderboard.getTimeoutMs=200")
    game.wikary_scores["delay_ms"] = 800
    game.keyboard.press("ArrowDown")
    game.keyboard.press("Enter")
    assert wait_scene(game, "Scores")
    wait_js(game, "!__wikary.game.scene.getScene('Scores').wait", 5)
    assert game.evaluate("__wikary.CFG.leaderboard.errorNet") in " ".join(scores_text(game))
    game.keyboard.press("Escape")
    assert wait_scene(game, "Title", 3)


def test_server_500_shows_error(game):
    game.wikary_scores["get_status"] = 500
    game.keyboard.press("ArrowDown")
    game.keyboard.press("Enter")
    assert wait_scene(game, "Scores")
    wait_js(game, "!__wikary.game.scene.getScene('Scores').wait", 3)
    assert "Brak połączenia z tablicą wyników" in " ".join(scores_text(game))
    game.keyboard.press("Enter")
    assert wait_scene(game, "Title", 3)


def test_post_400_is_graceful_and_list_still_shown(game):
    game.wikary_scores["post_status"] = 400
    game.wikary_scores["rows"] = [{"nick": "INNY", "score": 50, "time_ms": 8000, "created_at": "2026-12-04T15:00:00Z"}]
    start_level(game)
    game.evaluate("__wikary.GS.lives=3")
    finish_game(game)
    type_nick(game, "JA")
    game.keyboard.press("Enter")
    assert wait_scene(game, "Scores", 3)
    wait_js(game, "!__wikary.game.scene.getScene('Scores').wait", 3)
    text = " ".join(scores_text(game))
    assert "Nie udało się zapisać wyniku" in text
    assert "INNY" in text
    assert len(scores_log(game)["posts"]) == 1, "400 nie jest ponawiane"


def test_warmup_fires_on_load(game):
    healths = scores_log(game)["healths"]
    assert healths and all("/api/health" in u for u in healths), healths
    assert game.evaluate("Leaderboard.scoresUrl()").count("game=wikary") == 1


def test_warmup_failure_is_silent(page, base_url):
    page.wikary_scores["health_status"] = 503
    open_game(page, base_url)
    healths = scores_log(page)["healths"]
    assert healths and "/api/health" in healths[0], healths
    # brak console.error sprawdza conftest (503 health jest po cichu, tylko console.debug)


def test_post_retries_once_after_500_then_succeeds(game):
    game.wikary_scores["post_statuses"] = [500, 201]
    start_level(game)
    game.evaluate("__wikary.GS.lives=3; __wikary.GS.score=777; __wikary.GS.timeMs=12000")
    finish_game(game)
    game.evaluate("__wikary.GS.score=777; __wikary.GS.timeMs=12000")
    type_nick(game, "RETRY")
    game.keyboard.press("Enter")
    assert wait_scene(game, "Scores", 3)
    wait_js(game, "!__wikary.game.scene.getScene('Scores').wait", 5)
    assert len(scores_log(game)["posts"]) == 2
    assert json.loads(scores_log(game)["posts"][1]["body"])["nick"] == "RETRY"
    sc = game.evaluate("(()=>{const s=__wikary.game.scene.getScene('Scores'); return {hl:s.highlight, nick:s.rows[s.highlight]&&s.rows[s.highlight].nick}})()")
    assert sc["hl"] >= 0 and sc["nick"] == "RETRY", sc
    assert "Nie udało się zapisać" not in " ".join(scores_text(game))


def test_saving_label_and_can_leave_during_post(game):
    game.wikary_scores["delay_ms"] = 1500
    start_level(game)
    game.evaluate("__wikary.GS.lives=3")
    finish_game(game)
    type_nick(game, "WAIT")
    game.keyboard.press("Enter")
    assert wait_scene(game, "Scores", 3)
    label = game.evaluate("(__wikary.game.scene.getScene('Scores').wait||{}).text")
    assert label == "Zapisywanie…", label
    game.keyboard.press("Escape")
    assert wait_scene(game, "Title", 3)


def test_skip_does_not_post(game):
    start_level(game)
    game.evaluate("__wikary.GS.lives=3")
    finish_game(game)
    game.keyboard.press("Escape")
    assert wait_scene(game, "Title", 3)
    assert scores_log(game)["posts"] == []
