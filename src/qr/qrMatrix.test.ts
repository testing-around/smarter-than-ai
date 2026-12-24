import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { joinUrlForRoom, qrMatrix } from './qrMatrix';

describe('QR matrix', () => {
  it('builds a square matrix with finder patterns for a join URL', () => {
    const url = joinUrlForRoom('http://192.168.1.20:8787', 'WXYZ');
    assert.equal(url, 'http://192.168.1.20:8787/join/WXYZ');
    const matrix = qrMatrix(url);
    assert.ok(matrix.length >= 21);
    assert.equal(matrix.length, matrix[0]?.length);
    // Finder patterns sit in the three corners.
    assert.equal(matrix[0]?.[0], true);
    assert.equal(matrix[0]?.[6], true);
    assert.equal(matrix[6]?.[0], true);
    assert.equal(matrix[3]?.[3], true);
    const last = matrix.length - 1;
    assert.equal(matrix[0]?.[last], true);
    assert.equal(matrix[last]?.[0], true);
  });

  it('is deterministic for the same join URL', () => {
    const url = joinUrlForRoom('http://100.64.1.8:8787/', 'K7MP');
    assert.deepEqual(qrMatrix(url), qrMatrix(url));
  });
});
