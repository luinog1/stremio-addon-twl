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
    assert.equal(stream.seedersKnown, true);
    assert.equal(stream.size, undefined);
    assert.match(stream.name, /YTS/);
});

test('deduplicates hashes, keeps the strongest real seed count and combines sources', () => {
    const [stream] = buildStreams([
        { hash: 'abcdef0123456789abcdef0123456789abcdef01', title: 'Film 1080p', source: 'YTS', seeds: 12 },
        { hash: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01', title: 'Film 1080p WEB-DL release', source: 'TPB', seeds: 30 },
    ]);

    assert.equal(stream.infoHash, 'abcdef0123456789abcdef0123456789abcdef01');
    assert.equal(stream.seeders, 30);
    assert.equal(stream.description, 'Film 1080p WEB-DL release');
    assert.match(stream.name, /YTS \+ TPB/);
});

test('puts well-seeded 4K first, but keeps weak 4K below a healthy 1080p', () => {
    const streams = buildStreams([
        { hash: '0000000000000000000000000000000000000001', title: 'Movie 2160p HDR', seeds: 15, source: 'A' },
        { hash: '0000000000000000000000000000000000000002', title: 'Movie 1080p WEB-DL', seeds: 55, source: 'B' },
        { hash: '0000000000000000000000000000000000000003', title: 'Movie 4K WEB-DL', seeds: 3, source: 'C' },
    ]);

    assert.deepEqual(streams.map(stream => stream.infoHash), [
        '0000000000000000000000000000000000000001',
        '0000000000000000000000000000000000000002',
        '0000000000000000000000000000000000000003',
    ]);
});

test('does not treat synthetic or unknown seed counts as verified availability', () => {
    const streams = buildStreams([
        { hash: '0000000000000000000000000000000000000001', title: 'Movie 4K', seeds: 0, seedersKnown: false, source: 'HTML scraper' },
        { hash: '0000000000000000000000000000000000000002', title: 'Movie 1080p', seeds: 3, source: 'API scraper' },
    ]);

    assert.equal(streams[0].infoHash, '0000000000000000000000000000000000000002');
    assert.equal(streams[0].seedersKnown, true);
    assert.equal(streams[1].seedersKnown, false);
    assert.equal(streams[1].seeders, undefined);
    assert.match(streams[1].name, /\? seeds/);
});

test('merging an unknown fallback never overwrites a known seed count', () => {
    const [stream] = buildStreams([
        { hash: 'abcdef0123456789abcdef0123456789abcdef01', title: 'Film 1080p', source: 'API', seeds: 0 },
        { hash: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01', title: 'Film 1080p WEB-DL', source: 'HTML', seeds: 5, seedersKnown: false },
    ]);

    assert.equal(stream.seeders, 0);
    assert.equal(stream.seedersKnown, true);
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
