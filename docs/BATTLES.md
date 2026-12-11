# Battles: design

Asked for on 2026-12-11. The first part, the battle as an event on the strategic server, is built (`strategic-server/src/battle.js`, see [Built](#built)); the rest is not yet. Each idea is put in one of three layers, because they need very different things:

| Layer | What it needs | Can start |
|---|---|---|
| **S**, strategic server | Only our own code. Battles there are numbers of troops, morale and orders (`armies.js`, `units.js`), and that is where they can grow | Now |
| **G**, inside the game | Control over Kenshi's camera, input and characters. Kenshi's engine is closed, and the plugin only draws over its picture today | After the engine is decided (the MeitouClient question) |
| **B**, broadcast | Somebody's game sending video, and a public address for the map (see `reports/`: a relay with a public IP) | Text and map now; video after G |

## What is there today

- Armies with a general, troops, elite troops, morale and supply. Battles in the field and sieges are rounds of numbers. An army flees when its morale falls under 15.
- Units by size (section to army), each with an order (line, assault, hold, flank, skirmish, forage, reserve, sabotage), a leader, members who serve in it, and special forces.
- Spy networks per nation: an estimate of another nation's strength, exact with a full network, up to ±50 % with none.
- Messengers that carry edicts along the roads.
- The live map, the minimap the Discord bot draws, and the chat.

## The battle as an event (S)

A battle becomes a thing of its own with two sides, an **objective** (a place, a fort, a bridge, an army) and stages:

1. **Approach.** Cavalry carries flags. A ruler or warlord who comes is surrounded by palace guards, rides a named legendary horse or a carriage, and is marked by an umbrella in the nation's colour.
2. **Parley**, only if both sides have a high official present: a few moments of talk, then each goes back to the line. The troops chant and beat their weapons, which raises morale on that side.
3. **Orders**, a few minutes: tasks for each unit (shield wall against a charge, archers with fire arrows on a point, beasts forward). A leader may offer a **duel** with terms: the army of whoever is killed or badly maimed retreats. Honourable nations keep the terms; bandits and pirates may not, by a chance set by the kind of faction.
4. **Fight**, in rounds as today, but unit by unit, and the ground matters: hills, rivers, forests, walls.
5. **End**: the side that cannot hold the objective retreats or is wiped out. An attacker short of supplies, with a grim outlook, can **fall back** to the nearest camp or city. The wounded go to field hospitals with medics, and come back over days.

**Supplies planned before.** What an army takes is chosen when it is raised and costs money and weight: siege ladders, trebuchets built from scrap, fire arrows, food, medicine, beasts (decorated elephants, bulls, dogs with the banner and some armour). Without them some orders cannot be given.

**Ranks of training.** Recruit, trained, veteran, crack troops, special forces. Training sets how well a unit follows orders, holds its formation and resists fear.

**Fear.**
- Weak soldiers can **panic**: for a while they follow no order and may run, freeze or attack the wrong side.
- What comes of it depends on the nation's law: nothing, a fine, expulsion or execution. It goes into the nation's justice and into how loyal the others feel.
- A **war cry** from a fierce fighter lowers the morale of enemies within earshot. The more legendary the fighter, the more it breaks formations and assaults.
- In very rare cases, a low-ranked soldier in a hopeless spot **dies of fright**.

**The dead and wounded.** Each one gets a record: cause of death, wounds by type (cut, blunt, arrow, fire, fall, fright), and the time from the first wound to death or collapse. A soldier who is down may wait to be revived. In G, selecting a body shows the wounds drawn on it.

**Responsibility.** A soldier with enough battles can be given a partner or a few NPCs. He answers for them and may give them some orders while nobody higher is near. This extends the units' leaders and members.

## Intelligence and fog of war (S)

- The live map shows the enemy only where a scout, spy, messenger or counter-intelligence action has seen it. Spy networks already work this way for a nation's strength.
- A report travels to the lord by walkie-talkie, pager, carrier pigeon, trained dog, runner or rider. Each has its own speed, range and chance of being lost or caught. The world's technology decides which exist.
- When the report arrives, the **strategy map** marks what was seen:
  - unit types and training (recruits to special forces);
  - mounts, firepower, vehicles and siege ladders;
  - the kind of movement (marching, gathering, attacking, retreating);
  - a **threat level** with its colour.
- The table map in the palace is the same view. In F1 now; as a real object in the palace later (G).
- **Reporters are judged:**
  - A report is compared with what really happened.
  - False or wrong reports bring punishment, by the same law as panic.
  - Warning of an attack well before it comes brings trust and promotion: more cats a day, and items the officials choose.

## The chronicle (S and B)

- A **scribe** in a battle writes it down, with a notebook item. A higher scribe carries a hand camera, which is a second view of the battle.
- **War photographers** are enlisted to stay out of danger and record the victories. Their report goes to the officials and the ruler, and from there to the realm through the live map.
- Anybody on the server who is not in the fight can follow it:
  - **Now:** the text and the battle map, on the web, in F1 and through the Discord bot, with the minimap it already draws. Recorded, so it can be played back.
  - **Later:** the cinematic camera, as video to special devices in the game, Discord, Twitch or a phone. Video needs a player's game to capture and send it (G, B), and a public address.

## Inside the game (G)

- **Ordinary soldiers** play in first or third person and receive formations from their commander.
- **The commander** uses Kenshi's usual camera from above and may take control of the NPCs in his squad. A player whose soldier dies or falls may wait to be revived, or take another soldier of the same rank.
- **Formations on the ground**, trebuchets, archers firing far and in volleys, war cries, chants, umbrellas, beasts and the parley are shown, not only counted.

Kenshi itself has squads and an overhead camera, and no formations. First person, an over-the-shoulder camera, WASD and a manual combat mode exist as a mod, Direct Control for Kenshi (GPL-3.0), but only under RE_Kenshi, which runs Kenshi 1.0.65 while KenshiMP needs 1.0.68; see `reports/Opciones técnicas para Art of War.md`. All of G waits for the decision on the engine.

## Built

The battle as an event, on the strategic server (`battle.js`, tests in `test/battle.test.js`). Battles without leaders, players or equipment fight exactly as before.

- **The battle.** It begins when armies at war meet at a place, or an army besieges it. The side that came is the attacker; the place is the objective. It ends when the attackers have gone (the defender held), or nobody defends the place and it is not the defender's any more (the attacker won). Ended battles are kept 120 days.
- **Stages.** A **parley** of one day when both sides have a general: the troops chant (+3 morale). When a player commands either side of a field battle, **three days for orders** (30 seconds with `play.sh`). Sieges begin at once. Then the **fight**.
- **Leaders.** A ruler in person rides a named horse under an umbrella, with the palace guard counted.
- **Duels.** A general may challenge during the parley or the orders (`duel`); a general without a player answers at once, a player answers with `answer_duel`. The duel is fought when the fight begins: the loser is killed or maimed, and his army withdraws if his nation keeps its word (builders 95 %, warmongers 85 %, opportunists 40 %). Breaking the terms costs the nation cohesion and gives the enemy war score.
- **War cries.** A fierce general gives one by himself when the fight begins; a commander can order it once (`war_cry`). The enemy's morale falls more the more legendary the fighter, and their fear rises that day.
- **Training.** Recruit (`levy: true` when raising: half price), trained, veteran, crack, special forces. It sets a unit's worth and how easily it panics; each battle teaches, up to crack troops.
- **Fear.** After each day of fighting a unit may panic: for a day or two it obeys no order, and some of its men run. The nation's law (`set_panic_law`: forgive, fine, expel, execute) decides their fate; executions steady the army for ten days and cost cohesion. Rarely a recruit dies of fright.
- **Equipment** (`kit` when raising): ladders, trebuchets, fire arrows, medicine, dogs, bulls and elephants, with a price and a limit per army size. Ladders and trebuchets weaken walls and forts; fire arrows and beasts hit harder; beasts frighten the enemy; medicine saves more of the wounded.
- **The dead and wounded.** Losses are split into wounded and dead, and the dead by cause: cut, blunt, arrow, fire, fall, fright, executed, wounds. The wounded heal at home, die slowly abroad, and come back to the garrison when the army is disbanded. Named members serving in an army collect wounds by type and day, and fall after enough; players and rulers are carried off instead, and revived when the battle ends.
- **Shown** in `/v1/map` (`battles`, to everybody), in `/v1/realm` (the nation's battles, its panic law, each army's equipment and wounded, each unit's training and panic) and as events: `parley`, `duel`, `terms_broken`, `war_cry`, `fright`, `battle_end`.

Not yet: the F1 screens for all of it, equipment for armies the AI raises, and the ground (hills, rivers, forests) in the fight.

## Order of work

1. **S: the battle as an event.** Built, except the ground. Next: its screens in F1.
2. **S: intelligence.** Who has seen what, how reports travel, threat levels, and judging the reporters. The fog of war on the live map.
3. **S and B: the chronicle.** Scribes and photographers, the report to the ruler, playback, and the Discord bot following a battle.
4. **G and B:** in the game and on video, once the engine is decided.
