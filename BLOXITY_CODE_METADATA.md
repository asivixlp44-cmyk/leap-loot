---
game: Leap Loot
slug: leap-loot
canDie: false
hasScore: true
multiplayer: true
hostedOnBoxity: true
roomSize: 12
gameplayAds: false
inAppPurchases: false
---

# Leap Loot: Boxity integration notes

Answers from the developer (2026-12-01):

- **canDie: false.** Nobody dies in Leap Loot, so the game never calls `Legion.SDK.deathScreen`.
  - Every leap lands safely on the Leap Field, and nothing on the island or the field hurts you.
  - Boxity's "Reset Character" (`respawn_request`) sends you home to your hut, or to the plaza if you have no plot yet.
- **hasScore: true.** Four boards, declared in `shared/config.js` (`LEADERBOARDS`).
  - The client calls `leaderboard.define()` right after init.
  - The server reports every score from server-owned state (`server/src/LeapRoom.js` through `server/src/bloxity.js` `queueScore`)
    and sends them in batches every 15 s.

  | id | label | order | mode | format | reset |
  |---|---|---|---|---|---|
  | `jump` | Longest Jump | desc | best | number | weekly |
  | `power` | Jump Power | desc | best | compact | none |
  | `shells` | Shells Earned | desc | sum | compact | weekly |
  | `crates` | Crates Opened | desc | sum | number | weekly |

  When each one is reported:
  - `jump`: when a landing beats your longest leap. The flight is the server's own: it works out the distance from your Jump Power and
    the moment you stopped the power meter (checked against its own clock), and lands you itself.
  - `power`: about once a second, only when your highest Jump Power has gone up.
  - `shells`: every Shell as it becomes yours (your Shell Chest collected, the Shells inside a crate, rewards, quests, codes).
  - `crates`: +1 for every crate opened.

  Only `legion_` identities are reported. The in-world LONGEST JUMP and JUMP POWER boards on the north shore show the server's own top 10.
  The Leaderboards panel opens Boxity's own (`leaderboard.open('jump')`).
- **Gameplay banners: off.** The screens declared:
  - `panel`: Critters, Index, the Shop (Gear, Upgrades, Boosts, Styles), Rebirth, Quests, Daily, Gifts, Wheel, Codes, Leaderboards,
    Settings, Stats.
  - `gameplay`: declared with no banners.

  There is no start menu, lobby or results screen: you land straight on Shellby Island, and opening a crate is part of play.
- **No in-app purchases.** Everything costs Shells or Gems earned in the game, so there is no Gems purchase and no webhook.
- **Rewarded ads:**
  - `x2-luck`: x2 Luck for 6 minutes.
  - `x2-shells`: x2 Shells for 6 minutes.
  - `free-crate`: a crate from your furthest zone.

  Each is offered only while `ads.isAvailable()`. The server checks every token with `POST {BLOXITY_API_URL}/v1/ads/reward/verify`
  before granting anything (`LeapRoom.onAd`), and a token counts once.

Where things live:

- **Client SDK wrapper:** `client/src/bloxity.js`. It holds:
  - the only `onUserChanged` subscription;
  - the environment helper `env()` (every Boxity URL comes from what Boxity tells the page; prod when it's told nothing);
  - avatar slots, the character kit and custom characters;
  - chat, ads, leaderboards and settings.
- **Avatars:** `client/src/avatar.js`. It draws every slot from `avatar.getAccessorySlots()`, uses the platform character kit when
  `character.canDress` is true, loads custom characters from `avatar.getCharacterFor`, and takes skins from
  `avatar.getSkinTextureUrlFor`. Leap Loot's own poses are added on top: the overhead press, the springboard crouch, the six flight
  styles, opening a crate.
- **Server:** `server/src/bloxity.js` handles:
  - identity: `POST /v1/auth/game-token/verify`, with `carriedFrom` guest progress;
  - rewarded-ad verification;
  - the leaderboards report;
  - profile stats (Longest Jump, Top Jump Power, Shells Earned, Crates Opened, Rebirths, Critters Found, Legendaries Found, Playtime).

  Guest progress adoption is in `server/src/profiles.js` (`adoptGuestProgress`). Open Rooms come from
  `server/src/legion-room-reporter.js` (`installRoomReporter()` after `listen`).
- **Matchmaking:** `client/src/main.js` `serverEndpoint()` resolves a pod with `Legion.SDK.net.resolveEndpoint('leap-loot')` on every
  connect.
  - It builds a new Client each time and retries with a backoff for up to a minute.
  - No socket ever opens to `leap-loot.host.bloxity.io`.
  - A `?roomId=` joins that room through its pod's relay first (`{playUrl}/v1/dir/leap-loot/list`), else normal matchmaking.
- **Chat:** with Boxity chat, each player's latest line shows over their head, found by their Boxity id (`PlayerState.bx`).
- **Emotes:** `game.registerFeature('emotes')` runs right after init. `play_emote` plays on your avatar and is relayed to the room.
- **Ad breaks:** `ads.onBreakStart` stops the frame loop and suspends the audio; `onBreakEnd` resumes both.
- **Party play / CrazyGames instant join:** automatic.
  - The SDK is loaded by script tag from `https://sdk.bloxity.io/v1/legion-sdk.min.js` before the game's code.
  - Every connect goes through `net.resolveEndpoint` then `joinOrCreate`.
  - The room's `maxClients` is 12, and nobody is ever moved to another room.
  - P is never bound (it's Boxity's pause menu on CrazyGames).
