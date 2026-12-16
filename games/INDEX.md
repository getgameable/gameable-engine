Generated from games/catalog.json by tools/games/build.mjs.

# Game lookup

- 1. NAME: lowercase the request; if it contains a game name or alias, that game is the match.
- 2. MECHANICS: otherwise score each game on routing.genres, routing.keywords, camera, players and movement; best 3.
- 3. TEMPLATE: if the match has template_status "exists", start from that template; "port"/"planned": start from its base template and build the rest from the card (rules, camera, controls, ui_hud, look_feel).
- 4. MISS: if the best score is weak or the template is "unsupported", build from the closest card AND send a miss report: {prompt, best matches with scores, template used, what the request needs that no card covers}.
- Never ship a trademarked name, character or art from ip_note; rebuild the rules and the feel.

## Templates

| id | status | base | camera |
|---|---|---|---|
| arcade-board | exists | arcade-board | fixed overhead / high top-down |
| shooter | exists | fps | first-person (third-person option) |
| brawler | exists | action | third-person follow |
| adventure | exists | third-person | third-person follow |
| party-tactics | exists | strategy | top-down / isometric, pan, rotate and zoom |
| obby-race | exists | race | third-person follow |
| party-arena | exists | party-arena | third-person follow |
| horror-coop | exists | horror-coop | first-person |
| ball-sport | exists | ball-sport | broadcast / third-person |
| kart | exists | kart | chase (vehicle) |
| golf | exists | golf | orbit behind the ball |
| tycoon | exists | tycoon | third-person follow |
| hangout-roleplay | exists | hangout-roleplay | third-person / orbit |
| survival-craft | exists | survival-craft | third-person / first-person |
| life-sim | exists | life-sim | third-person follow |

## Cards

- [steal-an-egg](steal-an-egg.md) — Steal An Egg; tycoon/exists → tycoon; steal an egg, steal a egg, egg stealing simulator, steal eggs and hatch pets
- [brookhaven-rp](brookhaven-rp.md) — Brookhaven RP; hangout-roleplay/exists → hangout-roleplay; brookhaven, brook haven, brookhaven roleplay, brookhaven rp
- [murder-mystery-2](murder-mystery-2.md) — Murder Mystery 2; party-arena/exists → party-arena; mm2, murder mystery, murder mystery 2, murder mistery
- [adopt-me](adopt-me.md) — Adopt Me!; hangout-roleplay/exists → hangout-roleplay; adopt me, adoptme, adopt me pets, adopt a pet
- [steal-a-brainrot](steal-a-brainrot.md) — Steal a Brainrot; tycoon/exists → tycoon; steal a brainrot, steal brainrot, steal a brain rot, brainrot stealing game
- [99-nights-in-the-forest](99-nights-in-the-forest.md) — 99 Nights in the Forest; survival-craft/exists → survival-craft; 99 nights, 99 nights in forest, 99 nights in the woods, 99 noites na floresta
- [blox-fruits](blox-fruits.md) — Blox Fruits; brawler/exists → action; blox fruit, blox fruits, bloxfruits, block fruits
- [rivals](rivals.md) — RIVALS; shooter/exists → fps; rivals, roblox rivals, rivals fps, rivals duels
- [dress-to-impress](dress-to-impress.md) — Dress To Impress; hangout-roleplay/exists → hangout-roleplay; dti, dress to impress, dress2impress, dress to impresion
- [fisch](fisch.md) — Fisch; hangout-roleplay/exists → hangout-roleplay; fisch, fish roblox, fisch fishing, fisch simulator
- [the-strongest-battlegrounds](the-strongest-battlegrounds.md) — The Strongest Battlegrounds; brawler/exists → action; tsb, strongest battlegrounds, the strongest battleground, saitama battlegrounds
- [doors](doors.md) — DOORS; horror-coop/exists → horror-coop; doors, roblox doors, doors hotel, doors horror
- [volleyball-legends](volleyball-legends.md) — Volleyball Legends; ball-sport/exists → ball-sport; volleyball legends, haikyuu legends, volley legends, roblox volleyball
- [tower-of-hell](tower-of-hell.md) — Tower of Hell; obby-race/exists → race; toh, tower of hell, tower hell, torre do inferno
- [grow-a-garden](grow-a-garden.md) — Grow a Garden; tycoon/exists → tycoon; gag, grow a garden, grow garden, growagarden
- [pillars-hive](pillars-hive.md) — PILLARS; party-arena/exists → party-arena; pillars, hive pillars, random item pillars, last one standing on pillars
- [go-up-for-brainrots](go-up-for-brainrots.md) — GO UP FOR BRAINROTS; tycoon/exists → tycoon; go up brainrots, jump for brainrots, brainrot jump simulator, 7875-7934-3852
- [star-wars-droid-tycoon](star-wars-droid-tycoon.md) — Star Wars Droid Tycoon; tycoon/exists → tycoon; droid tycoon, star wars tycoon, robot workshop tycoon, 7865-8305-9184
- [steal-the-brainrot-fortnite](steal-the-brainrot-fortnite.md) — STEAL THE BRAINROT; tycoon/exists → tycoon; steal a brainrot fortnite, steal brainrots, brainrot stealing simulator, 3225-0366-8885
- [box-pvp-hive](box-pvp-hive.md) — BOX PVP; shooter/exists → fps; box pvp, box fights, boxfight, hive box pvp
- [tilted-zone-wars-am](tilted-zone-wars-am.md) — TILTED ZONE WARS (AM); shooter/exists → fps; tilted zone wars, tilted towers zonewars, am zone wars, prettyboy zonewars
- [the-pit-free-for-all](the-pit-free-for-all.md) — The Pit - Free For All; shooter/exists → fps; the pit, pit ffa, thepit, geerzy pit
- [bed-wars-goodgamers](bed-wars-goodgamers.md) — Bed Wars; shooter/exists → fps; bedwars fortnite, bed wars trios, good gamers bedwars, 7048-8422-2298
- [crazy-red-vs-blue](crazy-red-vs-blue.md) — CRAZY RED VS BLUE; shooter/exists → fps; crazy rvb, red vs blue, red versus blue, rojo vs azul
- [only-up-fortnite-army](only-up-fortnite-army.md) — Only Up Fortnite!; obby-race/exists → race; onlyup, only up, only up fortnite, sube sin caer
- [horror-deathrun-fallzera](horror-deathrun-fallzera.md) — HORROR DEATHRUN; obby-race/exists → race; horror parkour, 400 horror deathrun, fallzera deathrun, 3790-5254-6852
- [supermarket-prop-hunt-mall](supermarket-prop-hunt-mall.md) — Supermarket Prop Hunt Mall; party-arena/exists → party-arena; supermarket prop hunt, mall prop hunt, jonessy prop hunt, cache cache supermarche
- [abyss-ouch](abyss-ouch.md) — ABYSS; horror-coop/exists → horror-coop; abyss fortnite, abyss divers, ouch abyss, underwater salvage horror
- [counter-strike-2](counter-strike-2.md) — Counter-Strike 2; shooter/exists → fps; cs2, cs 2, counter strike, counterstrike
- [dota-2](dota-2.md) — Dota 2; unsupported/none → none; dota, dota2, defense of the ancients, defence of the ancients
- [pubg-battlegrounds](pubg-battlegrounds.md) — PUBG: BATTLEGROUNDS; shooter/exists → fps; pubg, playerunknown's battlegrounds, player unknown battlegrounds, battlegrounds
- [apex-legends](apex-legends.md) — Apex Legends; shooter/exists → fps; apex, apex legends, apexlegends, hero battle royale
- [marvel-rivals](marvel-rivals.md) — Marvel Rivals; shooter/exists → fps; rivals, marvel rivals, marvelrivals, superhero team shooter
- [rust](rust.md) — Rust; survival-craft/exists → survival-craft; rust survival, rust game, facepunch rust, survival like rust
- [grand-theft-auto-v](grand-theft-auto-v.md) — Grand Theft Auto V; adventure/exists → third-person; grand theft auto, gta, gta v, gta 5
- [baldurs-gate-3](baldurs-gate-3.md) — Baldur's Gate 3; party-tactics/exists → strategy; bg3, baldurs gate, baldur gate 3, baldur's gate
- [stardew-valley](stardew-valley.md) — Stardew Valley; tycoon/exists → tycoon; stardew, stardewvalley, star dew valley, sdv
- [palworld](palworld.md) — Palworld; survival-craft/exists → survival-craft; pal world, palword, pals survival, pokemon with guns
- [elden-ring](elden-ring.md) — Elden Ring; brawler/exists → action; eldenring, elder ring, soulslike, souls like elden ring
- [helldivers-2](helldivers-2.md) — Helldivers 2; shooter/exists → fps; helldivers, hell divers 2, helldivers2, hd2
- [goose-goose-duck](goose-goose-duck.md) — Goose Goose Duck; party-arena/exists → party-arena; ggd, goosegooseduck, duck duck goose game, goose game impostor
- [schedule-i](schedule-i.md) — Schedule I; tycoon/exists → tycoon; schedule 1, schedule one, schedule i, schedule uno
- [among-us](among-us.md) — Among Us; party-arena/exists → party-arena; amongus, amogus, sus game, impostor game
- [repo](repo.md) — R.E.P.O.; horror-coop/exists → horror-coop; repo, r e p o, r.e.p.o, repo game
- [lethal-company](lethal-company.md) — Lethal Company; horror-coop/exists → horror-coop; lethal, lethalcompany, lethal co, company game
- [content-warning](content-warning.md) — Content Warning; horror-coop/exists → horror-coop; contentwarning, content waring, spooktube game, spööktube
- [fall-guys](fall-guys.md) — Fall Guys; obby-race/exists → race; fall guys ultimate knockout, fallguys, fall guy, bean game
- [peak](peak.md) — PEAK; obby-race/exists → race; peak game, peak climbing, peak co op, mountain friends game
- [human-fall-flat](human-fall-flat.md) — Human: Fall Flat; obby-race/exists → race; human fall flat, humanfallflat, hff, human falls flat
- [phasmophobia](phasmophobia.md) — Phasmophobia; horror-coop/exists → horror-coop; phasmo, phasmofobia, phasmophobia game, ghost hunting co op
- [party-animals](party-animals.md) — Party Animals; party-arena/exists → party-arena; partyanimals, party animal, animal brawler, furry gang beasts
- [chained-together](chained-together.md) — Chained Together; obby-race/exists → race; chained, chain together, chained toghether, chainedtogether
- [crab-game](crab-game.md) — Crab Game; party-arena/exists → party-arena; crabgame, dani crab game, crab games, squid game with friends
- [supermarket-together](supermarket-together.md) — Supermarket Together; tycoon/exists → tycoon; super market together, supermarkettogether, supermarket co op, supermercado juntos
- [golf-with-your-friends](golf-with-your-friends.md) — Golf With Your Friends; golf/exists → golf; golf with friends, gwyf, gw yf, golfwithyourfriends
- [space-invaders](space-invaders.md) — Space Invaders; arcade-board/exists → arcade-board; space invaders, spaceinvaders, invasores del espacio, invasores do espaço
- [pac-man](pac-man.md) — Pac-Man; arcade-board/exists → arcade-board; pacman, pac man, puck man, comecocos
- [street-fighter-ii](street-fighter-ii.md) — Street Fighter II: The World Warrior; brawler/exists → action; street fighter 2, sf2, sfii, streetfighter
- [donkey-kong](donkey-kong.md) — Donkey Kong; arcade-board/exists → arcade-board; donkey kong arcade, dk, jumpman, donkeykong
- [ms-pac-man](ms-pac-man.md) — Ms. Pac-Man; arcade-board/exists → arcade-board; ms pacman, mspacman, miss pac man, mrs pacman
- [asteroids](asteroids.md) — Asteroids; arcade-board/exists → arcade-board; asteroids arcade, asteroides, asteroids like game, space rocks
- [defender](defender.md) — Defender; arcade-board/exists → arcade-board; defender arcade, williams defender, side scrolling rescue shooter
- [centipede](centipede.md) — Centipede; arcade-board/exists → arcade-board; centipede arcade, ciempiés, centopeia, bug shooter
- [pong](pong.md) — Pong; arcade-board/exists → arcade-board; pong arcade, ping pong arcade, paddle tennis, jogo pong
- [breakout](breakout.md) — Breakout; arcade-board/exists → arcade-board; break out, brick breaker, rompe ladrillos, quebra blocos
- [frogger](frogger.md) — Frogger; arcade-board/exists → arcade-board; frogger arcade, frog crossing, ranita, sapo atravessando
- [galaga](galaga.md) — Galaga; arcade-board/exists → arcade-board; galaga arcade, galagga, galaga shooter, space bugs
- [tetris-sega-1988](tetris-sega-1988.md) — Tetris (Sega, 1988); arcade-board/exists → arcade-board; tetris, tétris, sega tetris, tetris arcade
- [bomberman](bomberman.md) — Bomberman; arcade-board/exists → arcade-board; bomber man, atomic punk, dynablaster, dyna blaster
- [dig-dug](dig-dug.md) — Dig Dug; arcade-board/exists → arcade-board; digdug, dig dug arcade, dig dug namco, pump monsters
- [wii-sports](wii-sports.md) — Wii Sports; party-arena/exists → party-arena; wii bowling, wii tennis, WiiSports, sports resort like wii
- [mario-kart-8-deluxe](mario-kart-8-deluxe.md) — Mario Kart 8 Deluxe; kart/exists → kart; mario kart, mariokart, mk8, mk8dx
- [nba-2k25](nba-2k25.md) — NBA 2K25; ball-sport/exists → ball-sport; nba 2k, 2k25, nba2k, basketball simulator
- [mario-tennis-aces](mario-tennis-aces.md) — Mario Tennis Aces; ball-sport/exists → ball-sport; mario tennis, tennis aces, tenis mario, tênis do mario
- [mario-strikers-battle-league](mario-strikers-battle-league.md) — Mario Strikers: Battle League; ball-sport/exists → ball-sport; mario strikers, battle league football, mario football, mario futbol
- [mario-golf-super-rush](mario-golf-super-rush.md) — Mario Golf: Super Rush; golf/exists → golf; mario golf, super rush, speed golf, golf mario
- [sonic-all-stars-racing-transformed](sonic-all-stars-racing-transformed.md) — Sonic & All-Stars Racing Transformed; kart/exists → kart; sonic racing transformed, sega all stars, sega superstar racing, sonic kart
- [ea-sports-fc-24](ea-sports-fc-24.md) — EA Sports FC 24; ball-sport/exists → ball-sport; ea fc, fc24, fifa, fifa 24
- [knockout-city](knockout-city.md) — Knockout City; ball-sport/exists → ball-sport; dodgeball city, dodgebrawl, knock out city, queimada
- [blue-lock-rivals](blue-lock-rivals.md) — Blue Lock: Rivals; ball-sport/exists → ball-sport; blue lock rivals, blr, bluelock, anime soccer
- [rocket-league](rocket-league.md) — Rocket League; ball-sport/exists → ball-sport; rl, rocketleague, car soccer, soccar
- [super-mega-baseball-3](super-mega-baseball-3.md) — Super Mega Baseball 3; ball-sport/exists → ball-sport; super mega baseball, smb3 baseball, arcade baseball, beisbol
- [windjammers-2](windjammers-2.md) — Windjammers 2; ball-sport/exists → ball-sport; windjammers, wind jammers, flying disc tennis, frisbee pong
- [nba-jam-1993](nba-jam-1993.md) — NBA Jam (1993); ball-sport/exists → ball-sport; nba jam, nbajam, boomshakalaka basketball, 2 on 2 basketball
- [creature-collector](creature-collector.md) — Creature-collecting RPG; adventure/exists → third-person; pokemon, pokemon-like, monster tamer, creature collector
