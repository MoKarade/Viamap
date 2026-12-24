import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/**
 * Static and structural verification suite for the Dirty Dozen security invariants
 * against our Firestore security rules and firebase-blueprint.json.
 */
const rulesText = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('rules start with rules_version 2 and global default-deny catch-all', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('every collection in firebase-blueprint.json has an explicit match block', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.ok(paths.length >= 6);
  for (const pathKey of paths) {
    const segment = pathKey.split('/').slice(-2).join('/');
    assert.ok(
      rulesText.includes(`match /${segment}`),
      `Missing match block for ${pathKey} (${segment})`,
    );
  }
});

test('Dirty Dozen guards: email_verified, isValidId, request.time, terminal status lock, PII isolation, Master Gate', () => {
  assert.match(rulesText, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesText, /function isValidId\(id\)/);
  assert.match(rulesText, /incoming\(\)\.createdAt\s*==\s*request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt\s*==\s*request\.time/);
  assert.match(rulesText, /existing\(\)\.status\s*!=\s*'completed'/);
  assert.match(rulesText, /allow list:\s*if false;/); // users PII list disabled
  assert.match(rulesText, /function isTripOwner\(tripId\)/);
  assert.match(rulesText, /data\.tags\.size\(\)\s*<=\s*10/);
  assert.match(rulesText, /data\.sampledPoints\.size\(\)\s*<=\s*250/);
});

test('no blanket signed-in list rules exist', () => {
  assert.doesNotMatch(rulesText, /allow list:\s*if\s*isSignedIn\(\)\s*;/);
  assert.doesNotMatch(rulesText, /allow read:\s*if\s*isSignedIn\(\)\s*;/);
});
