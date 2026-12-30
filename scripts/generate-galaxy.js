const fs = require("fs");
const path = require("path");

const TOKEN = process.env.GH_TOKEN;
const USERNAME = process.env.GITHUB_USER;

if (!TOKEN || !USERNAME) {
    throw new Error("GH_TOKEN and GITHUB_USER are required");
}

// Years to show in the galaxy (one GraphQL request per year)
const YEARS = [2025, 2026];

const OUTPUT_DIR = path.join(__dirname, "..", "assets");
const OUTPUT_FILE = path.join(OUTPUT_DIR, "contribution-galaxy.svg");

const WIDTH = 1200;
const HEIGHT = 500;

// Color palettes per year (low -> high intensity)
const PALETTES = {
    2025: ["#1e3a8a", "#2563eb", "#06b6d4", "#38bdf8", "#a5f3fc"], // electric cyan-blue
    2026: ["#5b21b6", "#7c3aed", "#c084fc", "#e879f9", "#fae8ff"]  // cosmic violet-magenta
};
const DEFAULT_PALETTE = PALETTES[2026];

async function fetchYear(year) {
    const query = `
        query($username: String!, $from: DateTime!, $to: DateTime!) {
            user(login: $username) {
                contributionsCollection(from: $from, to: $to) {
                    contributionCalendar {
                        totalContributions
                        weeks {
                            contributionDays {
                                date
                                contributionCount
                            }
                        }
                    }
                }
            }
        }
    `;

    const from = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
    const endOfYear = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
    const now = new Date();
    // Never request the future: cap "to" at now for the current year
    const to = endOfYear > now ? now : endOfYear;

    const response = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${TOKEN}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            query,
            variables: {
                username: USERNAME,
                from: from.toISOString(),
                to: to.toISOString()
            }
        })
    });

    if (!response.ok) {
        throw new Error(
            `GitHub API error: ${response.status} ${response.statusText}`
        );
    }

    const result = await response.json();

    if (result.errors?.length) {
        throw new Error(result.errors.map(e => e.message).join("; "));
    }

    const calendar =
        result.data?.user?.contributionsCollection?.contributionCalendar;

    if (!calendar) {
        throw new Error(`Could not retrieve contribution calendar for ${year}`);
    }

    // Weeks can spill into adjacent years, so keep only this year's days
    return calendar.weeks
        .flatMap(week => week.contributionDays)
        .filter(day => day.date.startsWith(String(year)));
}

async function fetchContributions() {
    const allDays = [];

    for (const year of YEARS) {
        const days = await fetchYear(year);
        console.log(`  ${year}: ${days.length} days`);
        allDays.push(...days);
    }

    // De-duplicate by date and sort chronologically
    const byDate = new Map(allDays.map(d => [d.date, d]));
    const days = [...byDate.values()].sort((a, b) =>
        a.date.localeCompare(b.date)
    );

    const total = days.reduce((sum, d) => sum + d.contributionCount, 0);

    return { days, total };
}

function random(seed) {
    let value = seed;

    return () => {
        value = (value * 16807) % 2147483647;
        return (value - 1) / 2147483646;
    };
}

function escapeXml(value) {
    return String(value).replace(/[<>&'"]/g, char => ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        "'": "&apos;",
        '"': "&quot;"
    })[char]);
}

function createSparklePath(cx, cy, r) {
    const inner = r * 0.28;
    return [
        `M ${cx.toFixed(2)} ${(cy - r).toFixed(2)}`,
        `L ${(cx + inner).toFixed(2)} ${(cy - inner).toFixed(2)}`,
        `L ${(cx + r).toFixed(2)} ${cy.toFixed(2)}`,
        `L ${(cx + inner).toFixed(2)} ${(cy + inner).toFixed(2)}`,
        `L ${cx.toFixed(2)} ${(cy + r).toFixed(2)}`,
        `L ${(cx - inner).toFixed(2)} ${(cy + inner).toFixed(2)}`,
        `L ${(cx - r).toFixed(2)} ${cy.toFixed(2)}`,
        `L ${(cx - inner).toFixed(2)} ${(cy - inner).toFixed(2)}`,
        "Z"
    ].join(" ");
}

function createGalaxy(days, total) {
    const rand = random(42);

    const centerX = WIDTH / 2;
    const centerY = HEIGHT / 2 + 12;

    const maxCount = Math.max(
        1,
        ...days.map(day => day.contributionCount)
    );
    const activeDays = days.filter(day => day.contributionCount > 0).length;

    let peakPoint = null;
    const stars = [];
    const starHalos = [];

    // Generate contribution stars along a 3D perspective spiral
    days.forEach((day, index) => {
        const progress = index / Math.max(1, days.length - 1);

        const angle =
            progress * Math.PI * 20 +
            (rand() - 0.5) * 0.35;

        const radius =
            42 + progress * 365 +
            rand() * 20;

        const depth = (rand() - 0.5) * 140;
        const count = day.contributionCount;
        const perspective = 1 + depth / 640;

        // Slight galaxy tilt (-10 deg) for dynamic 3D feel
        const rawX = Math.cos(angle) * radius * perspective;
        const rawY = Math.sin(angle) * radius * 0.34 * perspective + depth * 0.44;
        const tilt = -0.14;
        const x = centerX + rawX * Math.cos(tilt) - rawY * Math.sin(tilt);
        const y = centerY + rawX * Math.sin(tilt) + rawY * Math.cos(tilt);

        const intensity = count / maxCount;
        const starSize = count === 0 ? 0.65 : 1.15 + intensity * 3.8;

        const year = day.date.slice(0, 4);
        const colors = PALETTES[year] || DEFAULT_PALETTE;
        const colorIndex = Math.min(
            colors.length - 1,
            Math.floor(intensity * colors.length)
        );

        const color = count === 0 ? "#2d3a5c" : colors[colorIndex];
        const opacity = count === 0 ? 0.3 : 0.6 + intensity * 0.4;

        if (count > 0) {
            starHalos.push(`
                <circle
                    cx="${x.toFixed(2)}"
                    cy="${y.toFixed(2)}"
                    r="${(starSize * 3.1).toFixed(2)}"
                    fill="${color}"
                    opacity="${(0.08 + intensity * 0.18).toFixed(2)}"
                />
            `);
        }

        stars.push(`
            <circle
                cx="${x.toFixed(2)}"
                cy="${y.toFixed(2)}"
                r="${starSize.toFixed(2)}"
                fill="${color}"
                opacity="${opacity.toFixed(2)}"
            >
                <title>${escapeXml(day.date)}: ${count} contributions</title>
            </circle>
        `);

        // Bright white-hot core for high-intensity days
        if (intensity >= 0.45) {
            stars.push(`
                <circle
                    cx="${x.toFixed(2)}"
                    cy="${y.toFixed(2)}"
                    r="${(starSize * 0.42).toFixed(2)}"
                    fill="#ffffff"
                    opacity="${(0.65 + intensity * 0.35).toFixed(2)}"
                />
            `);
        }

        if (count === maxCount && count > 0 && !peakPoint) {
            peakPoint = { x, y, date: day.date, count, color };
        }
    });

    // Background starfield + 4-point sparkle stars
    const particles = [];
    for (let i = 0; i < 180; i++) {
        const x = rand() * WIDTH;
        const y = rand() * HEIGHT;
        const size = 0.35 + rand() * 1.25;
        const palette = ["#cbd5e1", "#93c5fd", "#d8b4fe", "#a5f3fc"];
        const fill = palette[Math.floor(rand() * palette.length)];

        particles.push(`
            <circle
                cx="${x.toFixed(2)}"
                cy="${y.toFixed(2)}"
                r="${size.toFixed(2)}"
                fill="${fill}"
                opacity="${(0.12 + rand() * 0.5).toFixed(2)}"
            />
        `);
    }

    for (let i = 0; i < 14; i++) {
        const x = 40 + rand() * (WIDTH - 80);
        const y = 40 + rand() * (HEIGHT - 80);
        const r = 3.5 + rand() * 5.5;
        particles.push(`
            <path
                d="${createSparklePath(x, y, r)}"
                fill="#e2e8f0"
                opacity="${(0.25 + rand() * 0.45).toFixed(2)}"
            />
        `);
    }

    // Tilted 3D orbital telemetry rings
    const rings = [110, 195, 285, 375].map((radius, index) => {
        const isCyan = index % 2 === 0;
        const dash = index % 2 === 1 ? 'stroke-dasharray="4 8"' : 'stroke-dasharray="140 24 12 24"';
        return `
            <ellipse
                cx="${centerX}"
                cy="${centerY}"
                rx="${radius}"
                ry="${(radius * 0.34).toFixed(2)}"
                fill="none"
                stroke="${isCyan ? "#38bdf8" : "#a855f7"}"
                stroke-width="${index === 3 ? "1" : "0.75"}"
                ${dash}
                opacity="${index === 3 ? "0.22" : "0.15"}"
                transform="rotate(-8 ${centerX} ${centerY})"
            />
        `;
    });

    // Peak day beacon
    const peakBeacon = peakPoint
        ? `
        <g>
            <circle
                cx="${peakPoint.x.toFixed(2)}"
                cy="${peakPoint.y.toFixed(2)}"
                r="11"
                fill="none"
                stroke="#f0abfc"
                stroke-width="1"
                stroke-dasharray="3 3"
                opacity="0.75"
            />
            <path
                d="${createSparklePath(peakPoint.x, peakPoint.y, 7)}"
                fill="#ffffff"
                opacity="0.95"
            >
                <title>Peak Day (${escapeXml(peakPoint.date)}): ${peakPoint.count} contributions</title>
            </path>
        </g>
        `
        : "";

    const yearLabel = YEARS.length > 1
        ? `${YEARS[0]} – ${YEARS[YEARS.length - 1]}`
        : String(YEARS[0]);

    return `
    <svg
        xmlns="http://www.w3.org/2000/svg"
        width="${WIDTH}"
        height="${HEIGHT}"
        viewBox="0 0 ${WIDTH} ${HEIGHT}"
        role="img"
        aria-label="3D GitHub Contribution Galaxy for ${escapeXml(USERNAME)}"
    >
        <defs>
            <radialGradient id="spaceBg" cx="50%" cy="52%" r="72%">
                <stop offset="0%" stop-color="#0f1b3d"/>
                <stop offset="55%" stop-color="#060b1c"/>
                <stop offset="100%" stop-color="#02040b"/>
            </radialGradient>

            <radialGradient id="nebulaCyan" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#06b6d4" stop-opacity="0.22"/>
                <stop offset="60%" stop-color="#2563eb" stop-opacity="0.06"/>
                <stop offset="100%" stop-color="#02040b" stop-opacity="0"/>
            </radialGradient>

            <radialGradient id="nebulaViolet" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#c026d3" stop-opacity="0.20"/>
                <stop offset="60%" stop-color="#7c3aed" stop-opacity="0.06"/>
                <stop offset="100%" stop-color="#02040b" stop-opacity="0"/>
            </radialGradient>

            <radialGradient id="core">
                <stop offset="0%" stop-color="#ffffff"/>
                <stop offset="14%" stop-color="#a5f3fc"/>
                <stop offset="38%" stop-color="#8b5cf6" stop-opacity="0.65"/>
                <stop offset="100%" stop-color="#15133b" stop-opacity="0"/>
            </radialGradient>

            <linearGradient id="titleGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#38bdf8"/>
                <stop offset="50%" stop-color="#a78bfa"/>
                <stop offset="100%" stop-color="#f0abfc"/>
            </linearGradient>

            <linearGradient id="borderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.45"/>
                <stop offset="50%" stop-color="#8b5cf6" stop-opacity="0.2"/>
                <stop offset="100%" stop-color="#e879f9" stop-opacity="0.45"/>
            </linearGradient>

            <filter id="softGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="4" result="blur"/>
                <feMerge>
                    <feMergeNode in="blur"/>
                    <feMergeNode in="SourceGraphic"/>
                </feMerge>
            </filter>
        </defs>

        <!-- Deep Space Canvas -->
        <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#spaceBg)" rx="20"/>

        <!-- Nebula Clouds -->
        <ellipse cx="${centerX - 180}" cy="${centerY - 25}" rx="340" ry="150" fill="url(#nebulaCyan)" transform="rotate(-12 ${centerX} ${centerY})"/>
        <ellipse cx="${centerX + 190}" cy="${centerY + 35}" rx="330" ry="145" fill="url(#nebulaViolet)" transform="rotate(-8 ${centerX} ${centerY})"/>

        <!-- Outer Frame & Corner Telemetry Accents -->
        <rect x="1.5" y="1.5" width="${WIDTH - 3}" height="${HEIGHT - 3}" rx="19" fill="none" stroke="url(#borderGrad)" stroke-width="1.5"/>
        <path d="M 24 14 L 44 14 M 14 24 L 14 44" stroke="#38bdf8" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
        <path d="M ${WIDTH - 24} 14 L ${WIDTH - 44} 14 M ${WIDTH - 14} 24 L ${WIDTH - 14} 44" stroke="#e879f9" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
        <path d="M 24 ${HEIGHT - 14} L 44 ${HEIGHT - 14} M 14 ${HEIGHT - 24} L 14 ${HEIGHT - 44}" stroke="#38bdf8" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
        <path d="M ${WIDTH - 24} ${HEIGHT - 14} L ${WIDTH - 44} ${HEIGHT - 14} M ${WIDTH - 14} ${HEIGHT - 24} L ${WIDTH - 14} ${HEIGHT - 44}" stroke="#e879f9" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>

        <!-- Background Starfield -->
        ${particles.join("")}

        <!-- 3D Orbital Rings -->
        ${rings.join("")}

        <!-- Star Halos & Contribution Stars -->
        <g>
            ${starHalos.join("")}
        </g>
        <g filter="url(#softGlow)">
            ${stars.join("")}
        </g>

        <!-- Central Galaxy Core -->
        <circle cx="${centerX}" cy="${centerY}" r="95" fill="url(#core)" opacity="0.85"/>
        <circle cx="${centerX}" cy="${centerY}" r="7" fill="#ffffff" filter="url(#softGlow)"/>

        <!-- Peak Day Beacon -->
        ${peakBeacon}

        <!-- Top-Left Header HUD -->
        <g transform="translate(38, 34)">
            <rect x="0" y="0" width="182" height="22" rx="11" fill="#0f172a" fill-opacity="0.75" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="1"/>
            <circle cx="13" cy="11" r="3" fill="#38bdf8"/>
            <text x="23" y="14.5" font-size="10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600" fill="#bae6fd" letter-spacing="1.2">
                3D CONTRIBUTION UNIVERSE
            </text>

            <text x="0" y="54" font-size="26" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif" font-weight="800" fill="url(#titleGradient)" letter-spacing="0.8">
                CONTRIBUTION GALAXY
            </text>

            <text x="1" y="75" font-size="12" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#94a3b8" letter-spacing="0.5">
                @${escapeXml(USERNAME)} · ${escapeXml(yearLabel)}
            </text>
        </g>

        <!-- Top-Right Telemetry Card -->
        <g transform="translate(${WIDTH - 322}, 34)">
            <rect x="0" y="0" width="284" height="74" rx="14" fill="#090f24" fill-opacity="0.78" stroke="#8b5cf6" stroke-opacity="0.32" stroke-width="1"/>

            <text x="20" y="26" font-size="10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#94a3b8" letter-spacing="1">
                TOTAL CONTRIBUTIONS
            </text>
            <text x="20" y="55" font-size="24" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif" font-weight="800" fill="#ffffff">
                ${total.toLocaleString("en-US")}
            </text>

            <line x1="162" y1="16" x2="162" y2="58" stroke="#334155" stroke-width="1"/>

            <text x="178" y="26" font-size="10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#94a3b8" letter-spacing="0.8">
                ACTIVE DAYS
            </text>
            <text x="178" y="42" font-size="13" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif" font-weight="700" fill="#38bdf8">
                ${activeDays} days
            </text>
            <text x="178" y="59" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#e879f9">
                Peak: ${maxCount}/day
            </text>
        </g>

        <!-- Bottom-Left Year Legend -->
        <g transform="translate(38, ${HEIGHT - 36})">
            <rect x="0" y="-12" width="265" height="24" rx="12" fill="#090f24" fill-opacity="0.72" stroke="#334155" stroke-opacity="0.6" stroke-width="1"/>
            <circle cx="16" cy="0" r="4" fill="#38bdf8"/>
            <text x="26" y="3.5" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#cbd5e1">2025</text>

            <circle cx="76" cy="0" r="4" fill="#e879f9"/>
            <text x="86" y="3.5" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#cbd5e1">2026</text>

            <circle cx="136" cy="0" r="3" fill="#2d3a5c"/>
            <text x="145" y="3.5" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#64748b">Idle</text>

            <path d="${createSparklePath(192, 0, 5)}" fill="#ffffff"/>
            <text x="203" y="3.5" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#f0abfc">Peak</text>
        </g>

        <!-- Bottom-Right Footer Tagline -->
        <text
            x="${WIDTH - 38}"
            y="${HEIGHT - 32}"
            font-size="10.5"
            font-family="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#64748b"
            text-anchor="end"
            letter-spacing="2.2"
        >
            EVERY STAR REPRESENTS A DAY OF BUILDING
        </text>
    </svg>
    `;
}

async function main() {
    console.log("Fetching GitHub contributions...");

    const { days, total } = await fetchContributions();

    console.log(`Fetched ${days.length} contribution days`);
    console.log(`Total contributions: ${total}`);

    const svg = createGalaxy(days, total);

    fs.mkdirSync(OUTPUT_DIR, { recursive: true });

    fs.writeFileSync(OUTPUT_FILE, svg, "utf8");

    console.log(`Galaxy generated: ${OUTPUT_FILE}`);
}

main().catch(error => {
    console.error("Galaxy generation failed:", error);
    process.exit(1);
});
