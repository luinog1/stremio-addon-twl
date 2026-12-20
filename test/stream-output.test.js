'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildStreams } = require('../stream-output');

test('emits native Stremio torrent streams without an addon-hosted video URL', () => {
    const [stream] = buildStreams([{
        hash: '0123456789ABCDEF0123456789ABCDEF01234567',
        title: 'Example.Movie.2026.2160p.WEB-DL',
        source: 'YTS',
        seeds: 42,
        size: '14.39 GB',
    }]);

    assert.equal(stream.infoHash, '0123456789abcdef0123456789abcdef01234567');
    assert.equal(stream.url, undefined);
    assert.equal(stream.behaviorHints.notWebReady, undefined);
    assert.equal(stream.behaviorHints.filename, 'Example.Movie.2026.2160p.WEB-DL');
    assert.equal(stream.seeders, 42);
    assert.equal(stream.size, undefined);
    assert.equal(stream.name.includes('YTS'), true);
});

test('deduplicates hashes, keeps the strongest seed count and combines sources', () => {
    const [stream] = buildStreams([
        { hash: 'abcdef0123456789abcdef0123456789abcdef01', title: 'Film 1080p', source: 'YTS', seeds: 12 },
        { hash: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01', title: 'Film 1080p WEB-DL release', source: 'TPB', seeds: 30 },
    ]);

    assert.equal(stream.infoHash, 'abcdef0123456789abcdef0123456789abcdef01');
    assert.equal(stream.seeders, 30);
    assert.equal(stream.description, 'Film 1080p WEB-DL release');
    assert.match(stream.name, /YTS \+ TPB/);
});

test('preserves a valid file index for multi-file torrents', () => {
    const [stream] = buildStreams([{
        hash: 'fedcba9876543210fedcba9876543210fedcba98',
        title: 'Series S01E02',
        fileIdx: 3,
        source: 'Indexer',
    }]);

    assert.equal(stream.fileIdx, 3);
});

test('drops malformed scraper results and duplicate empty hashes', () => {
    assert.deepEqual(buildStreams([
        null,
        {},
        { hash: '', title: 'Invalid' },
    ]), []);
});
