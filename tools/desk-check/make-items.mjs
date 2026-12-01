#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const tiers = [
  { tier: 'starter', points: 1, mate: 2, cap: 4, minimum: 3, replies: 2, minutes: 5, model: 'light',
    why: 'A small board is quick to search. Play both replies to check that the mating move really changes.' },
  { tier: 'standard', points: 3, mate: 2, cap: 6, minimum: 5, replies: 3, minutes: 12, model: 'standard',
    why: 'Extra material creates competing keys. Check the reply tree and revise any defence that shares all its mates.' },
  { tier: 'showcase', points: 6, mate: 3, cap: 8, minimum: 6, replies: 3, minutes: 25, model: 'heavy',
    why: 'Search two further plies, rule out every shorter key and compare the winning second moves across defences.' },
];

// Each open commission has a suggested sketch. These coordinates are prompts,
// not a solution, and only the numeric conditions in the item spec are binding.
const commissions = [
  ['Two doors at the edge', 'Try a black king near the side with two flights still in sight. Give the solver a reason to follow each flight to a different mating square.', 'ka4 Kc4'],
  ['The waiting rook', 'Start with a rook off the back rank and look for a waiting move. A spare tempo can make a defender commit before the rook chooses its line.', 'ke8 Ke6 Ra4'],
  ['A pawn keeps time', 'Try giving Black a pawn that can spend a move while its king stays put. The cabinet needs a miniature in which passing the move to the other side changes the finish.', 'kh1 Kf3 pg5'],
  ['Around the corner', 'Sketch a king one step out of the corner. Contrast a retreat into the corner with a run along the rim so a solver can see what the key covers.', 'kg8 Ke6'],
  ['The distant queen', 'Place the queen well away from the black king and trace her available lines. Make the distance part of the puzzle by giving White more than one plausible approach.', 'kb1 Kc3 Qh6'],
  ['The king lends a hand', 'Move the white king near the action before placing the last attacker. Look for two mating nets whose difference turns on a square the king guards.', 'kh5 Kf5'],
  ['A pawn near home', 'Sketch a pawn on its home rank and compare the squares it can reach in one move. Turn a small change in pawn structure into a visible difference between two finishes.', 'kc8 Ke6 pb7'],
  ['Across the diagonal', 'Try a queen poised on a diagonal that misses the black king by one square. Let the key change the line of approach so the solver must read the board in two directions.', 'ka6 Kc5 Qe3'],
  ['The open file', 'Trace an empty file beside the defending king and test where a rook could enter. A short rook study can teach the difference between cutting off a file and giving a check.', 'kh4 Kf3 Rg1'],
  ['The last flight', 'Leave Black a route off the back rank when sketching the diagram. Build the second mate around that route so the apparent escape becomes part of the solution.', 'kd1 Kd3'],
  ['A defender with a choice', 'Try a black minor piece able to defend in two directions. Give its choices different consequences so a solver can explain why the first move works.', 'ka7 Kc6 bd5'],
  ['Bishop and barrier', 'Set a bishop near a line controlled by a rook. Use their different ranges to give the cabinet a study in which one guard can take over from the other.', 'kg1 Ke3 Bc4 Rh5'],
  ['The knight guard', 'Sketch a knight watching a flight square beside the black king. Test what happens if the knight changes posts and another attacker must cover the square it leaves.', 'kb8 Kd6 Nd7'],
  ['A rook behind the pawn', 'Place a pawn on a file a rook would like to use. Look for a pair of variations in which the same pawn is both an obstruction and a useful guard.', 'kh6 Kf5 Rg1 Pg4'],
  ['The long interposition', 'Try giving Black a sliding piece that can interpose from afar. Let the solver compare a line in which it blocks a check with a line in which the king moves.', 'kd8 Kf6 ba4'],
  ['Two colours of square', 'Sketch adjacent light and dark escape squares and choose guards for each. Show how differently the mating attack must be arranged when Black chooses its colour.', 'ka3 Kc3 Bf5'],
  ['Promotion in sight', 'Place a pawn one step from promotion and ask which replies still let it advance. A solver should have a reason to examine promotion even if another move proves the key.', 'kf8 Kd6 Pb7'],
  ['Clearing the rank', 'Try two white pieces on the same rank with the shorter-range piece in front. Turn the discovery of the rear piece’s line into an idea that is easy to replay.', 'kh2 Kf4 Ra3 Nc3'],
  ['The countercheck', 'Give Black a line towards the white king and test the defences that can give check. Fit one such resource into the mating net so the defender has a voice in the study.', 'kb1 Kd3 bh6'],
  ['A second front', 'Draw the main attack on one wing and leave a defender on the other. A long-range reply can bring that remote piece into the mating story.', 'kg8 Kf6 ba2'],
  ['Three moves by the rim', 'Sketch the defending king along an edge and work back from two different mating nets. Use the extra move to show how White reaches the right net only after Black has chosen a defence.', 'kh5 Kf5'],
  ['The late arrival', 'Try a rook that needs a second move to reach the decisive file. Leave the solver a tempting immediate check to compare with the slower approach.', 'kc1 Kc3 Rh7'],
  ['A changing blockade', 'Build around a blocked pawn and ask what changes when the blockader leaves. Let the extra move show why the timing of that release matters to the mate.', 'ka8 Kc6 Pb6 nb7'],
  ['The second diagonal', 'Set up two bishop lines leading towards the same wing. Use the second white move to transfer responsibility for a flight square between the lines.', 'kh1 Kf3 Be4 Bb3'],
  ['King on the march', 'Start with two white king steps that seem equally promising. Arrange the defences so the visitor can discover why only one route leaves enough time for mate.', 'ka5 Kd4 Rf8'],
  ['The pawn race', 'Sketch advanced pawns with a threat on each wing. Fit the race into three moves so that one branch makes White change plan before the pawn reaches the end.', 'kb8 Kd6 Pa6 pg3'],
  ['Unpinning the guard', 'Try a black guard on the line between a slider and its king. Let the solver investigate which continuations release the guard and which keep it tied down.', 'kf8 Kd6 Rf2 nf6'],
  ['A staircase of checks', 'Plan two possible checking lines at different depths. Look for a key that keeps both routes available until Black reveals which staircase White must follow.', 'kh3 Kf4 Ra2 Rb7'],
  ['Across the whole board', 'Place one attacker far from the black king and sketch the square where its line could open. Give that distant line a role after the key so the whole board repays inspection.', 'ka2 Kc3 Bh8'],
  ['The final reserve', 'Save one white resource for the last turn and test the apparent shortcut first. Close the cabinet with a study where a defender can demonstrate precisely why the extra move is necessary.', 'kg1 Ke3 Rd5'],
];

const founding = [
  ['A Move in Reserve', 'Study the distant queen on d8 and the white king on d1. The first cabinet miniature shows how the king can spend a move while the queen holds her line.'],
  ['The Promotion Threat', 'Inspect the black pawn on c2 before choosing a white move. Its four promotion choices give this founding study a defending resource a visitor can test for themselves.'],
  ['A Knight at the Rim', 'Follow the a-pawn to the last rank and compare its promotion choices. This founding three-mover introduces underpromotion as a way to change which squares White controls.'],
];

const teaching = [
  ['The Second Rank', 'Move the queen from h8 to the second rank and try both king flights. The white bishop holds the centre while the queen follows Black to a different mating square on either side.'],
  ['Two Queens at Work', 'Promote the c-pawn and leave the queen on b1 where she stands. The black king’s choice between a3 and a5 decides which of White’s two queens can finish the mate.'],
  ['Three Roads from b2', 'Trace the position after the queen reaches b2. A push of the g-pawn calls for the queen, a push of the b-pawn calls for the king, and a king flight to a4 calls for the bishop.'],
];

const idFor = number => 'c' + String(number).padStart(3, '0');
export const slotHints = Object.fromEntries(commissions.map(([, , hints], i) => [idFor(i + 4), hints.split(' ')]));

export function buildAllItems() {
  return Array.from({ length: 36 }, (_, i) => {
    const historical = i < 3;
    const reference = i >= 33;
    const reserved = historical || reference;
    const row = historical ? i : reference ? i - 33 : Math.floor((i - 3) / 10);
    const {tier, mate, cap, minimum, replies, minutes, model, why, points} = tiers[row];
    const [title, summary] = historical ? founding[i] : reference ? teaching[i - 33] : commissions[i - 3];
    const id = idFor(i + 1);
    const slot = 'studies/' + id + '.json';
    const needs = [
      `Compose an orthodox mate in exactly ${mate} White moves with one winning first move.`,
      `Use ${minimum} to ${cap} men in the starting diagram, including both kings.`,
      `Leave Black at least ${replies} legal replies after the key.`,
      'Give Black two replies with no winning White second move in common.',
      'Leave a diagram distance of at least 2 from every exhibit after alignment.',
    ];
    const guide = 'See docs/FORMAT.md for the four study fields and docs/QUALITY.md for scoring.';
    const command = 'node tools/desk-check/local.mjs ' + slot;
    const description = `The ${tier} floor requires the following. ${needs.join(' ')}`;
    const submission = reserved ? 'This is a reserved cabinet study.' : `Run ${command}. Open a pull request titled ${id} adding only ${slot}.`;
    const archive = historical ? ' The founding file retains its recorded admission.' : '';
    return {
      item_id: id, title,
      brief: [summary, description, guide + archive, submission].join('\n\n'),
      acceptance: `One legal study at ${slot} within 4,096 bytes. ${description}${archive}`,
      slot_path: slot, check_kind: 'auto', points, depends_on: [],
      spec: {mate_in: mate, max_pieces: cap, quality: {min_pieces: minimum, min_replies: replies, min_answers: 2, min_distance: 2}},
      detail: {summary, tier, effort: {minutes, model, why}, preview: `thumbs/${reserved ? '' : 'slot-'}${id}.svg`, needs},
    };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = new URL('../../desk/items/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  const items = buildAllItems();
  for (const item of items) {
    writeFileSync(new URL(`${item.item_id}.json`, directory), JSON.stringify(item, null, 2) + '\n');
  }
  console.log(`Wrote ${items.length} work items.`);
}
