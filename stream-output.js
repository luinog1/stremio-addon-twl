'use strict';

const QUALITY_RANKS = {
    '2160P': 7, '4K': 7, 'UHD': 7,
    '1080P': 6,
    '720P': 5,
    '480P': 4,
    'BDRIP': 3, 'HDRIP': 3, 'WEBRIP': 3, 'WEB-DL': 3, 'BLURAY': 3, 'HDTV': 3,
    '?': 1, 'CAM': 0, 'TS': 0, 'TELESYNC': 0,
};

function parseQuality(title) {
    if (!title) return '?';
    const match = title.match(/(2160p|4K|UHD|1080p|720p|480p|CAM|TS|TELESYNC|HDRip|BDRip|WEB-?DL|WEB-?Rip|BluRay|HDTV)/i);
    return match ? match[1].toUpperCase() : '?';
}

function getQualityRank(quality) {
    if (!quality) return 1;
    const normalized = quality.toUpperCase();
    for (const [label, rank] of Object.entries(QUALITY_RANKS)) {
        if (normalized.includes(label)) return rank;
    }
    return 1;
}

function toNonNegativeInteger(value) {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

/**
 * Convert scraper results into Stremio torrent streams.
 *
 * The infoHash field lets compatible clients (including Remux) resolve the
 * torrent themselves. No video URL is emitted, so this addon does not relay
 * the movie bytes and does not consume per-playback video egress.
 */
function buildStreams(torrents) {
    const deduplicated = new Map();

    for (const torrent of torrents) {
        if (!torrent || typeof torrent.hash !== 'string' || !torrent.hash.trim()) continue;
        const hash = torrent.hash.trim().toLowerCase();

        if (deduplicated.has(hash)) {
            const existing = deduplicated.get(hash);
            const source = torrent.source || 'Unknown';
            const sources = new Set((existing.source || '').split(' + ').filter(Boolean));
            if (!sources.has(source)) sources.add(source);
            existing.source = [...sources].join(' + ');
            existing.seeds = Math.max(toNonNegativeInteger(existing.seeds) || 0, toNonNegativeInteger(torrent.seeds) || 0);
            if (torrent.title && torrent.title.length > (existing.title || '').length) {
                existing.title = torrent.title;
            }
            if (!existing.filename && (torrent.filename || torrent.fileName)) {
                existing.filename = torrent.filename || torrent.fileName;
            }
            if (existing.fileIdx === undefined && (torrent.fileIdx !== undefined || torrent.file_idx !== undefined)) {
                existing.fileIdx = torrent.fileIdx ?? torrent.file_idx;
            }
        } else {
            deduplicated.set(hash, {
                ...torrent,
                hash,
                source: torrent.source || 'Unknown',
            });
        }
    }

    const uniqueTorrents = [...deduplicated.values()];
    uniqueTorrents.sort((a, b) => {
        const rankA = getQualityRank(a.quality || parseQuality(a.title));
        const rankB = getQualityRank(b.quality || parseQuality(b.title));
        if (rankA !== rankB) return rankB - rankA;
        return (toNonNegativeInteger(b.seeds) || 0) - (toNonNegativeInteger(a.seeds) || 0);
    });

    return uniqueTorrents.map(torrent => {
        const quality = torrent.quality || parseQuality(torrent.title);
        let info = '';
        if (torrent.codec) info += String(torrent.codec);
        if (torrent.audio) info += info ? ` ${torrent.audio}ch` : `${torrent.audio}ch`;
        if (torrent.size) info += info ? ` | ${torrent.size}` : String(torrent.size);
        const seeders = toNonNegativeInteger(torrent.seeds) || 0;
        info += info ? ` | ${seeders}` : String(seeders);

        const displayName = info
            ? `${quality} | ${info} | ${torrent.source || 'Unknown'}`
            : `${quality} | ${torrent.source || 'Unknown'}`;
        const displayDescription = torrent.title || 'Torrent stream';
        const filename = torrent.filename || torrent.fileName || torrent.title || undefined;
        const fileIdx = toNonNegativeInteger(torrent.fileIdx ?? torrent.file_idx);

        const stream = {
            infoHash: torrent.hash,
            name: displayName,
            title: displayDescription,
            description: displayDescription,
            seeders,
            behaviorHints: {
                bingeGroup: `render-proxy-${quality}`,
                ...(filename ? { filename } : {}),
            },
        };

        // Remux can select a specific file when a scraper has that metadata.
        if (fileIdx !== undefined) stream.fileIdx = fileIdx;

        return stream;
    });
}

module.exports = { buildStreams, parseQuality };
