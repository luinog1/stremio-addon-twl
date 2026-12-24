'use strict';

const QUALITY_RANKS = {
    '2160P': 7, '4K': 7, 'UHD': 7,
    '1080P': 6,
    '720P': 5,
    '480P': 4,
    'BDRIP': 3, 'HDRIP': 3, 'WEBRIP': 3, 'WEB-DL': 3, 'BLURAY': 3, 'HDTV': 3,
    '?': 1, 'CAM': 0, 'TS': 0, 'TELESYNC': 0,
};

const MIN_HEALTHY_4K_SEEDERS = 10;
const HIGH_AVAILABILITY_SEEDERS = 10;
const DECENT_AVAILABILITY_SEEDERS = 4;

function parseQuality(title) {
    if (!title) return '?';
    const match = title.match(/(2160p|4K|UHD|1080p|720p|480p|CAM|TS|TELESYNC|HDRip|BDRip|WEB-?DL|WEB-?Rip|BluRay|HDTV)/i);
    return match ? match[1].toUpperCase() : '?';
}

function getQualityRank(quality) {
    if (!quality) return 1;
    const normalized = String(quality).toUpperCase();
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

function getSeedData(torrent) {
    const seeds = toNonNegativeInteger(torrent.seeds) ?? 0;
    const known = torrent.seedersKnown === true ||
        (torrent.seedersKnown !== false && toNonNegativeInteger(torrent.seeds) !== undefined);
    return { seeds, known };
}

function getTorrentQuality(torrent) {
    if (torrent.quality && String(torrent.quality).trim() !== '?') return torrent.quality;
    return parseQuality(torrent.title);
}

function getAvailabilityTier(torrent) {
    const { seeds, known } = getSeedData(torrent);
    const qualityRank = getQualityRank(getTorrentQuality(torrent));

    if (!known) return 1;
    if (seeds === 0) return 0;

    // 4K is promoted only when its source reports at least 10 seeders.
    // Unknown or weak 4K results cannot outrank a well-seeded 1080p.
    if (qualityRank >= 7 && seeds >= MIN_HEALTHY_4K_SEEDERS) return 4;
    if (seeds >= HIGH_AVAILABILITY_SEEDERS) return 3;
    if (seeds >= DECENT_AVAILABILITY_SEEDERS) return 2;
    return 1;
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

            const currentSeedData = getSeedData(existing);
            const incomingSeedData = getSeedData(torrent);
            if (incomingSeedData.known &&
                (!currentSeedData.known || incomingSeedData.seeds > currentSeedData.seeds)) {
                existing.seeds = incomingSeedData.seeds;
                existing.seedersKnown = true;
            } else if (currentSeedData.known) {
                existing.seeds = currentSeedData.seeds;
                existing.seedersKnown = true;
            } else {
                existing.seeds = 0;
                existing.seedersKnown = false;
            }

            const currentQuality = getQualityRank(getTorrentQuality(existing));
            const incomingQuality = getQualityRank(getTorrentQuality(torrent));
            if (incomingQuality > currentQuality) {
                existing.quality = getTorrentQuality(torrent);
                if (torrent.title) existing.title = torrent.title;
            } else if (torrent.title && torrent.title.length > (existing.title || '').length) {
                existing.title = torrent.title;
            }

            if (!existing.filename && (torrent.filename || torrent.fileName)) {
                existing.filename = torrent.filename || torrent.fileName;
            }
            if (existing.fileIdx === undefined && (torrent.fileIdx !== undefined || torrent.file_idx !== undefined)) {
                existing.fileIdx = torrent.fileIdx ?? torrent.file_idx;
            }
        } else {
            const seedData = getSeedData(torrent);
            deduplicated.set(hash, {
                ...torrent,
                hash,
                seeds: seedData.seeds,
                seedersKnown: seedData.known,
                source: torrent.source || 'Unknown',
            });
        }
    }

    const uniqueTorrents = [...deduplicated.values()];
    uniqueTorrents.sort((a, b) => {
        const tierA = getAvailabilityTier(a);
        const tierB = getAvailabilityTier(b);
        if (tierA !== tierB) return tierB - tierA;

        const seedsA = getSeedData(a);
        const seedsB = getSeedData(b);
        if (tierA === 1 && seedsA.known !== seedsB.known) {
            return seedsA.known ? -1 : 1;
        }
        if (seedsA.seeds !== seedsB.seeds) return seedsB.seeds - seedsA.seeds;

        const qualityA = getQualityRank(getTorrentQuality(a));
        const qualityB = getQualityRank(getTorrentQuality(b));
        if (qualityA !== qualityB) return qualityB - qualityA;

        return String(a.source || '').localeCompare(String(b.source || ''));
    });

    return uniqueTorrents.map(torrent => {
        const quality = getTorrentQuality(torrent);
        const seedData = getSeedData(torrent);
        let info = '';
        if (torrent.codec) info += String(torrent.codec);
        if (torrent.audio) info += info ? ` ${torrent.audio}ch` : `${torrent.audio}ch`;
        if (torrent.size) info += info ? ` | ${torrent.size}` : String(torrent.size);
        info += info ? ` | ${seedData.known ? seedData.seeds : '?'} seeds` : `${seedData.known ? seedData.seeds : '?'} seeds`;

        const displayName = `${quality} | ${info} | ${torrent.source || 'Unknown'}`;
        const displayDescription = torrent.title || 'Torrent stream';
        const filename = torrent.filename || torrent.fileName || torrent.title || undefined;
        const fileIdx = toNonNegativeInteger(torrent.fileIdx ?? torrent.file_idx);

        const stream = {
            infoHash: torrent.hash,
            name: displayName,
            title: displayDescription,
            description: displayDescription,
            seedersKnown: seedData.known,
            behaviorHints: {
                bingeGroup: `twl-torrent-${quality}`,
                ...(filename ? { filename } : {}),
            },
        };

        // Preserve the numeric seeder field only when a source actually reported it.
        if (seedData.known) stream.seeders = seedData.seeds;
        if (fileIdx !== undefined) stream.fileIdx = fileIdx;

        return stream;
    });
}

module.exports = { buildStreams, parseQuality };
