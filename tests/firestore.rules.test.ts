import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

test('Firestore rules enforce Eight Pillars and match all firebase-blueprint.json collections', () => {
  const blueprint = JSON.parse(
    fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8')
  ) as {
    entities: Record<string, { required?: string[]; properties: Record<string, { maxLength?: number; pattern?: string }> }>;
    firestore: Record<string, { schema: { $ref: string } }>;
  };

  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');

  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match\s*\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /function isSafeImageOrEmpty\(val\)/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /request\.time/);

  // Every collection defined in firebase-blueprint.json must have a match block in firestore.rules
  for (const collectionPath of Object.keys(blueprint.firestore)) {
    const collectionName = collectionPath.split('/')[1];
    assert.ok(
      rules.includes(`match /${collectionName}/`),
      `firestore.rules missing match block for collection /${collectionName}`
    );
  }

  // Dirty Dozen invariants present in rules
  assert.match(rules, /match \/audit_snapshots\/\{snapshotId\}[\s\S]*?allow update, delete:\s*if false;/);
  assert.match(rules, /data\.amountPoisha is int && data\.amountPoisha > 0/);
  assert.match(rules, /val\.size\(\) <= 450000/);
  assert.doesNotMatch(rules, /allow read:\s*if isSignedIn\(\);/);
});
