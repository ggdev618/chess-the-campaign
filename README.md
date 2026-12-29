# Chess: The Campaign

Chess against six commanders. Steps 1 to 3 are done, and step 4 can be played: a normal board, with 3D scenes that tell the story of the moves.

## Play

```
npm install
npm run models    # once: downloads Maia-3 (11 MB) and copies Stockfish
npm run voice     # once, if you want a narrator: 326 MB
npm run dev
```

Type your name on the first screen, and the story calls the king by it. The game opens with a cutscene that explains the war. While a scene plays it fills the window, the board is small and gray, and nobody can move. When it is your turn the board becomes large again. Clicking the picture or pressing Space skips a scene, and Skip intro skips the opening.

## Play a friend

The game is online at https://ggdev618.github.io/chess-the-campaign/.

Choose "A friend" on the first screen and send the link. Both of you have to type a name: it is what the other one fights against, and what their narrator says. Each of you sees yourself as the king of Arden and is told the same battle from your own side. The picture and the board change places for both at the same moment: whoever is done first, or skips, waits for the other (`meet` in `src/online/online-match.ts`). Everybody on the board has the same name on both screens, and whenever one of you sees a scene, so does the other. The story is under `friend` in `content/wars/the-valley.json`, where `Rival` stands for the name. The game can run in two ways:

- **On your computer** (`npm run dev`), the referee is part of the server. That reaches a second window, but nobody elsewhere.
- **As a website** (`npm run voice:site` once, then `npm run build:site`, which makes `dist-site`), it is only files, so it can be on GitHub Pages. `.github/workflows/site.yml` puts it there. The referee is then in the browser tab of whoever made the link, so that tab has to stay open. What the two browsers say to each other goes through three free public relays at once, locked with a key that only the link has. The narrator is made in the browser of whoever plays, so the first visit downloads about 90 MB. `tools/publish.sh` puts what has been committed on GitHub, without the older history, and the website follows a few minutes later.

- The referee, which checks every move and keeps the clock: `src/online/room.ts`
- Who leads callers to their room: `src/online/desk.ts`, the same in both ways. What they say: `src/online/messages.ts`
- What carries it: `tools/room-server.ts` on your computer, and `src/online/relay.ts` with `src/online/mail.ts` on the website. The list of relays is `RELAYS`. They are free and come without a promise, so one may have to be replaced some day
- The browser's side: `src/online/line.ts` keeps the connection, `src/online/online-match.ts` follows the room, and `src/ui/online.ts` has the screens
- A lost connection comes back by itself, and so does a move that was lost with it. Either player can reload the page. After two minutes without the other player, you may take the win

## Checks

| Command | What it does |
|---|---|
| `npm test` | Rules, move counts, piece identity, clocks, style and bot tests, and whether the story tells the truth |
| `npm run check-screens` | Promotion, keyboard, resigning, errors, and the built game in Firefox and Safari's engine |
| `npm run play-all` | A full game against each commander through the real board |
| `npm run check-maia` | Compares Maia-3 in the browser with the official Python version |
| `npm run story-log` | Prints the story of 12 recorded games. Add `-- ruark` for one commander |
| `npm run tune` | Tuning games against plain Maia-3. Try `-- --only ruark --games 50` first |

The browser checks need `npx playwright install firefox chromium webkit` once.

## The scenes

Every sentence that is told has a scene of its own, with the words on the picture. The last one stays until the next move. There is no clock unless you choose one, and then it stops while scenes play.

- **The map** is in `src/story/map.ts`. Every square always belongs to the same place. `src/ui/valley-map.ts` draws them on the board, each with its own pattern and name, and the board lights up the one that the story is in. A dashed outline is another place that the scene reaches into, and a ring is somebody who is in it
- What a scene must show: `src/story/scene.ts`. It is chosen together with the sentence, so the two can't disagree, and `tests/onlooker.ts` checks that they don't
- Where people stand, what they do, and where the camera is: `src/stage/shots.ts`
- The places: `src/stage/places.ts`. Each has `wide` views, which show all of it
- How people stand and move: `src/stage/stance.ts`. Bows, ribbons, graves and banners: `src/stage/props.ts`
- Playing it all: `src/stage/stage.ts`. It also gets the other places ready during the opening, or while a scene is holding
- Showing the scenes one after the other, with their words: `src/ui/theatre.ts`. How long each caption stays is `captions`
- The large and the small board: `cinema` in `src/ui/game-screen.ts` and `src/ui/app.css`

To see any scene without playing a game, open one of these and click to play it again. Adding `&time=6` stops it at that moment.

- http://localhost:5173/scene-test.html?scene=tower&actor=bishop&ground=yourForestTower
- http://localhost:5173/scene-test.html?scene=dungeon&actor=pawn&ground=camp
- http://localhost:5173/scene-test.html?scene=walk&actor=queen&ground=yourPalace
- http://localhost:5173/scene-test.html?scene=vista&actor=pawn&ground=wheat
- http://localhost:5173/scene-test.html?scene=kill&actor=knight&foes=pawn&ground=village&around=pawn:1:0,knight:0:-1

## The narrator

Fable reads the story. The Voice button mutes him during a game. The voice is [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), which is free (Apache 2.0) and runs on this computer: nothing is sent anywhere. The server that `npm run dev` starts makes each sentence as it is needed. The website has no server, so there a smaller version of the same voice (92 MB, downloaded once by whoever plays) runs inside the browser. That needs several processor cores, which a browser only gives to a page that is closed off from other sites: `public/isolated.js` sees to that, and it is why the page loads twice on the first visit. If a computer is too slow, the story goes on with the words under the pictures.

- Who reads: `VOICE` in `src/ui/voices.ts`. Kokoro has other voices, and any English one will do
- Names it says wrong: spell them the way they sound in `content/pronounce.json`
- How fast it talks: `SPEED` in `src/voice/spoken.ts`. The silence after each caption: `PAUSE` and `BREATH` in `src/ui/theatre.ts`
- Taking out hiss, clicks and long gaps: `src/voice/clean.ts`

## The music

Two recordings play at once: `calm` is always there, and `tense`, with the drums, comes in when somebody is in danger. `tools/make-music.ts` holds the notes and works out every sound, so there is no license to think about. It is written as a circle, so the end runs into the beginning. After changing it, run `npm run music`, which needs macOS. How loud they are, and when the drums come in: `src/ui/music.ts`. The Music button turns it off.

## How it looks

Always daylight, natural light, about the year 1350. No fantasy: everybody wears what people of their rank wore then.

- **The people** are real bodies from [MakeHuman](http://www.makehumancommunity.org), in clothes that a cloth simulation has let fall on them. `npm run people` makes them again into `public/people` (it needs Python with `bpy`; see the top of `tools/make-people.ts`). What each piece wears: `tools/people/outfits.py`. Cloth, metal, skin, and the colours of both armies: `src/stage/person.ts`. Weapons and shields: `src/stage/gear.ts`
- **The horses** that knights ride: `src/stage/horse.ts`, and `tools/people/horse.py` for the horse itself
- **The places**: `src/stage/places.ts`, `src/stage/palace.ts` and `src/stage/ruin.ts`. Walls, towers, windows and roofs are built with `src/stage/masonry.ts`
- **Behind them** are photographed landscapes, chosen in `tools/fetch-skies.ts` (`npm run skies`), with real trees in front, made with `tools/bake-trees.py` and `tools/pack-trees.ts`
- **Light** for each place: `src/stage/light.ts`. The finish on the picture: `src/stage/filter.ts`
- **Rocks and plants** are scans. `npm run scans` downloads them and slims them down into `public/scans`; add `-- name` for just one

If the picture runs slowly it lowers its own sharpness until it is smooth.

## Changing a commander

Edit their file in `content/commanders`. In `style`, 1 is neutral, 2 is twice as likely and 0.5 is half as likely. After a style change, run the tuning games and adjust `ratingShift` until the score is between 43% and 57%.

Last tuning, December 28, 2026: 200 games each against plain Maia-3 at the commander's home level, give or take about 3.5 points. Other levels have not been tuned.

| Tobin | Aldith | Garrick | Ruark | Isaude | Osmund |
|---|---|---|---|---|---|
| 45.8% | 52.8% | 51.0% | 46.5% | 52.0% | 53.3% |

## Changing the story

The story is the king of Arden, whom you play, against the commander. It never says "you": it is always "the king". For every move, `src/story/ideas.ts` lists what it did and why it might have been made, `src/story/chronicle.ts` remembers what has happened so far, `src/story/rating.ts` decides what is worth telling, `src/story/told.ts` remembers what has been said so that no point is made twice, and `src/story/director.ts` follows up deaths. There are four files to edit:

- `content/wars/the-valley.json` has the opening, and a story for each commander: what they did to the king, asides, turning points, and five endings. Each part of the opening names the scene that is shown with it. `{Y}` is the king, with your name.
- `content/moves.json` has the sentences. Those that start with `why:` give a reason, and the others say what was done. `{a}` is who moved, `{v}` who died, `{x}` whoever the reason is about, `{at}` and `{to}` where, `{s}` whoever gave the order. `src/story/words.ts` fills the gaps. A line marked `range` is only for somebody `near` (within two squares, who fights hand to hand) or `far` (who shoots).
- `content/people.json` has everybody's name, what is said when they die, and the bonds: pairs who belong together, and what happens when they meet, when one of them dies, and after the battle. Each game picks two pairs from your side and one across both armies.
- `content/threads.json` has what a death leads to: somebody asks for the killer's name, goes after them, and gets there, comes too late, or dies trying.

**What is worth telling.** Everything that could be said about a move gets points, from what it does on the board and from the story so far. Below 40 (`BAR` in `src/story/rating.ts`) it isn't mentioned, and the game goes straight on. But never twice in a row, and a death is always told. `npm run story-log` prints how many moves were told in each game, so you can see what a change to the points does.

Five rules keep the story making sense and the chess fair:

- A turning point or ending may rely only on the commander's `history` and on what has just happened. A short game doesn't reach every aside, so nothing may depend on one.
- Every sentence about a move must be true, and so must its reason. `tests/witness.ts` replays each game without using the story's code and reports any claim that is false: who moved, who died, where, who was last, first, or in danger, and what a soldier had done before. The random games are in `tests/battles`, one file for each commander, so that they run at the same time. `npm test` runs it over 12 recorded games and 600 random ones.
- Somebody is only protected, or in danger, if taking them would really win something, counting everybody who could take back and what each piece is worth.
- A name never stands alone: it is always "Bishop Ursula", never just "Ursula". `src/story/words.ts` puts the piece in front.
- Threats are told as they are made, for both sides. The story never points out a mistake or a better move.

If you add a sentence that claims something new, teach the witness to check it. No test can tell whether a line is clear, so read a few games with `npm run story-log` too.

`src/story` must never import anything from the engines, and a test checks that.

## How people move

`src/stage/motion.ts` has three layers. **Steps** come from recordings of real people (`npm run motion` cuts them out again into `src/stage/gaits.json`) and are counted by the distance really covered, so a foot on the ground stays where it is. **Weight** makes the hips lead and the chest, head and hands follow, and swing a little past; it looks slightly ahead, so a blow still lands on time. **Standing still** is never quite still. What somebody does, and when, is still in `shots.ts` and `stance.ts`.

An even picture matters more than a sharp one. `Stage.pace` counts the pictures that come late and lowers the sharpness if there are more than a few.

The camera stays calm. A scene has as few cuts as possible, and no picture is left before there has been time to look at it (`LOOK` in `shots.ts`). Whoever runs is followed in one long take, which begins and ends gently. The camera glides from one shot to the next if they are close together, and only cuts if they aren't.

## Licenses

Bodies, faces and hair are from MakeHuman and its community, the horse is by [Lyndon Daniels](https://opengameart.org/content/rigged-horse), cloth, metal and stone surfaces are from [ambientCG](https://ambientcg.com), and rocks, plants, trees and landscapes are from [Poly Haven](https://polyhaven.com). All of it is CC0: free for any use, with no credit needed.

The recorded steps are from the motion capture library of Carnegie Mellon University (mocap.cs.cmu.edu), which is free for any use.

Maia-3 is AGPL. Stockfish.js, chessops, the piece images and the part of the narrator that knows how words sound (eSpeak NG) are GPL. So the whole game is under the AGPL, version 3 or later: see `LICENSE`. Whoever puts it online has to offer its source code, and on GitHub Pages the first page links to it.
