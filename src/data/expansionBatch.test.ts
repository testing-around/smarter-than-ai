import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import expansion from '../../data/expansion-batch-002.json';
import type { MasterCategory, Question } from '../types';
import { QUESTIONS, playableQuestionCount } from './bank';
import { dedupeKey, isPlayable } from './questionAccess';

const MASTER_CATEGORIES: MasterCategory[] = [
  'Math',
  'Science',
  'Space',
  'Geography',
  'History',
  'English',
  'Logic',
  'Animals',
  'Dinosaurs',
  'Human Body',
  'Weather',
  'Earth Science',
  'Technology',
  'Artificial Intelligence',
  'Money & Finance',
  'Government & Civics',
  'Sports',
  'Food',
  'Music',
  'Games & Gaming',
  'Kaiju',
  'Coding',
  'Cybersecurity',
  'Caribbean',
  'New Jersey',
  'Literature',
  'Art',
  'Mythology',
  'Inventions',
  'Nature & Environment',
];

const REQUIRED_FIELDS = [
  'question_id',
  'category',
  'subcategory',
  'difficulty',
  'grade_min',
  'grade_max',
  'question_type',
  'question',
  'choices',
  'correct_answer',
  'accepted_answers',
  'explanation',
  'time_limit_seconds',
  'base_points',
  'speed_bonus',
  'steal_allowed',
  'source_verified',
  'active',
  'quality_score',
] as const;

describe('expansion batch 002', () => {
  const rows = expansion as Question[];

  it('adds 150 to 200 verified playable questions', () => {
    assert.equal(rows.length >= 150 && rows.length <= 200, true);
    assert.equal(rows.every((row) => isPlayable(row)), true);
  });

  it('uses the master schema and exact category names', () => {
    const ids = new Set<string>();
    for (const [index, row] of rows.entries()) {
      for (const field of REQUIRED_FIELDS) {
        assert.equal(field in row, true, `${row.question_id} missing ${field}`);
      }
      assert.equal(row.question_id, `EXP2-${String(index + 1).padStart(3, '0')}`);
      assert.equal(ids.has(row.question_id), false);
      ids.add(row.question_id);
      assert.equal(MASTER_CATEGORIES.includes(row.category), true, row.category);
      assert.equal(row.question_type, 'MULTIPLE_CHOICE');
      assert.equal(row.difficulty >= 1 && row.difficulty <= 10, true);
      assert.equal(row.choices.length, 4);
      assert.equal(new Set(row.choices).size, 4);
      assert.equal(row.choices.includes(row.correct_answer), true);
      assert.equal(row.question.trim().length > 0, true);
      assert.equal(row.explanation.trim().length > 20, true);
      assert.equal(row.source_verified, true);
      assert.equal(row.active, true);
      assert.equal(row.quality_score >= 0.88 && row.quality_score <= 0.95, true);
    }
  });

  it('covers every master category and spreads difficulty', () => {
    const cats = new Set(rows.map((row) => row.category));
    assert.equal(cats.size, 30);
    assert.equal(rows.some((row) => row.difficulty <= 4), true);
    assert.equal(rows.some((row) => row.difficulty >= 5 && row.difficulty <= 7), true);
    assert.equal(rows.some((row) => row.difficulty >= 8), true);
  });

  it('does not duplicate any existing playable question', () => {
    const existing = QUESTIONS.filter((question) => !question.question_id.startsWith('EXP2-'));
    const existingKeys = new Set(existing.map((question) => dedupeKey(question.question, question.correct_answer)));
    const existingPrompts = new Set(existing.map((question) => dedupeKey(question.question, '')));
    const batchKeys = new Set<string>();
    for (const row of rows) {
      const key = dedupeKey(row.question, row.correct_answer);
      assert.equal(existingKeys.has(key), false, row.question);
      assert.equal(existingPrompts.has(dedupeKey(row.question, '')), false, row.question);
      assert.equal(batchKeys.has(key), false, row.question);
      batchKeys.add(key);
    }
  });

  it('raises the live playable bank by the full expansion batch', () => {
    const kept = QUESTIONS.filter((question) => question.question_id.startsWith('EXP2-'));
    assert.equal(kept.length, rows.length);
    assert.equal(playableQuestionCount(), QUESTIONS.length);
    assert.equal(playableQuestionCount() >= 680, true);
  });
});
