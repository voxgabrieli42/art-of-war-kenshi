# Battles: design

Asked for on 2026-12-11. Nothing here is built yet. Each idea is put in one of three layers, because they need very different things:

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

Kenshi has squads and an overhead camera of its own. It has no first person, no free movement with WASD and no formations. All of G waits for the decision on the engine.

## Order of work

1. **S: the battle as an event.** Stages, objectives, ground, supplies, training, fear and its law, war cries, duels and honour, falling back and hospitals, records of the dead. Tested like the rest of the server.
2. **S: intelligence.** Who has seen what, how reports travel, threat levels, and judging the reporters. The fog of war on the live map.
3. **S and B: the chronicle.** Scribes and photographers, the report to the ruler, playback, and the Discord bot following a battle.
4. **G and B:** in the game and on video, once the engine is decided.
