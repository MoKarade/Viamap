import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {aggregateExpensesByCategory, getExpenseCategoryLabel} from './budget.ts';

describe('aggregateExpensesByCategory', () => {
  it('returns an empty array when there are no valid positive expenses', () => {
    assert.deepEqual(aggregateExpensesByCategory([]), []);
    assert.deepEqual(
      aggregateExpensesByCategory([
        {category: 'food', amount: 0},
        {category: 'transport', amount: -15},
        {category: 'lodging', amount: Number.NaN},
      ]),
      [],
    );
  });

  it('aggregates amounts by category, computes percentages, and sorts descending', () => {
    const slices = aggregateExpensesByCategory([
      {category: 'transport', amount: 100},
      {category: 'lodging', amount: 250},
      {category: 'food', amount: 50},
      {category: 'transport', amount: 50},
      {category: 'food', amount: 50},
    ]);

    assert.equal(slices.length, 3);
    assert.equal(slices[0].category, 'lodging');
    assert.equal(slices[0].label, 'Hébergement');
    assert.equal(slices[0].amount, 250);
    assert.equal(slices[0].percentage, 50);

    assert.equal(slices[1].category, 'transport');
    assert.equal(slices[1].amount, 150);
    assert.equal(slices[1].percentage, 30);

    assert.equal(slices[2].category, 'food');
    assert.equal(slices[2].amount, 100);
    assert.equal(slices[2].percentage, 20);
  });

  it('resolves French labels for all categories', () => {
    assert.equal(getExpenseCategoryLabel('flight'), 'Vols');
    assert.equal(getExpenseCategoryLabel('lodging'), 'Hébergement');
    assert.equal(getExpenseCategoryLabel('food'), 'Repas');
    assert.equal(getExpenseCategoryLabel('transport'), 'Transport');
    assert.equal(getExpenseCategoryLabel('activity'), 'Activités');
    assert.equal(getExpenseCategoryLabel('gear'), 'Matériel');
    assert.equal(getExpenseCategoryLabel('other'), 'Autre');
  });
});
