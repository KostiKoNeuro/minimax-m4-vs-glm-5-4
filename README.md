# MiniMax M4 vs GLM-5.4: snow tube, GTA, bot battle, alien zoo

Two new Chinese models, the same prompts, both working as agents inside Claude Code. One prompt per test, a limit of $10 and 3 hours.

**▶ Play in your browser:** https://kostikoneuro.github.io/minimax-m4-vs-glm-5-4/
**🎬 Video (Russian):** https://youtu.be/4n69UCCpn0Y
**📊 Model ratings of the channel:** https://rating.kostya.app
**💬 Telegram:** https://t.me/kostik_neuro

> Русский: все игры открываются прямо в браузере по ссылке выше. Промпты в папке [`prompts/`](prompts/).

| # | Test | MiniMax M4 | GLM-5.4 |
|---|---|---|---|
| 1 | Snow tube downhill | [play](1-sled/minimax/) | [play](1-sled/glm/) |
| 2 | Our own GTA | [play](2-gta/minimax/) · [before the fix](2-gta/minimax-v1/) | [play](2-gta/glm/) |
| 3 | Snowball bot battle | [Frostbite](3-bots/arena/bots/minimax.js) | [Avalanche](3-bots/arena/bots/glm.js) · [watch](3-bots/arena/arena.html?blue=bots/glm.js&red=bots/minimax.js&blueLabel=GLM-5.4&redLabel=MiniMax%20M4) |
| 4 | Alien zoo | [play](4-zoo/minimax/) | [play](4-zoo/glm/) |

<details><summary>Results (spoiler)</summary>

2:2. Snow tube and GTA: MiniMax M4. Bot battle and zoo: GLM-5.4.

</details>

## Time and cost

| Test | MiniMax M4 | GLM-5.4 |
|---|---|---|
| 1 Snow tube | 62 min · $2.57 | 55 min · $10.04 |
| 2 GTA | 205 min · $12.57 | 111 min · $9.04 |
| 3 Bot battle | 168 min · $10.00 | 125 min · $2.20 |
| 4 Zoo | 78 min · $3.53 | 96 min · $9.57 |
| **Total** | **513 min · ≈$28.7** | **387 min · ≈$30.9** |

Time is the model's working time, estimated from the logs. Cost is from the tokens used, at CometAPI rates.

## Fixes in words

GLM-5.4 got two fixes in the GTA test (the hero locked inside a garage). MiniMax M4 got one in GTA (wheels and a black screen) and one in the zoo (the game did not start). Fixes are included in the time and cost of their test. No code was edited by hand in the games; for the browser battle both bot files are only wrapped in a function so they can run on one page.

Third-party assets and licences are listed in the README of each game folder.

## License · Лицензия

© 2026 Ботанутый Костя. All rights reserved. Play and read the code freely; copying, re-uploading the games to other sites (Yandex Games, Poki, CrazyGames, itch.io…) or selling them needs written permission. Details and third-party licenses: [LICENSE](LICENSE). Original: https://rating.kostya.app

Играть и смотреть код можно; копировать, перезаливать игры на другие площадки и продавать — только с письменного разрешения. Подробно: [LICENSE](LICENSE).
