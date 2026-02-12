/**
 * Sample Integration Server
 *
 * Demonstrates the Embedded UI integration with the Self-Assessment platform.
 *
 * Endpoints:
 *   GET  /                              → Serves the frontend
 *   GET  /api/skills                    → Lists available skills (proxies to assessment API)
 *   POST /api/start-assessment          → Starts assessment + generates launch token
 *   GET  /api/results                   → Lists completed assessment results
 *   POST /webhooks/assessment           → Receives webhook callbacks
 */
require('dotenv').config();

const express = require('express');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── Configuration ─────────────────────────────────────────────

const PORT = process.env.PORT || 4000;
const ASSESSMENT_API_BASE = process.env.ASSESSMENT_API_BASE || 'http://localhost:3000/api/v1';
const ASSESSMENT_API_KEY = process.env.ASSESSMENT_API_KEY || '';
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || 'dev-webhook-secret-min-16';

// In-memory store for demo purposes (use a real DB in production)
const assessmentResults = [];
const activeAssessments = [];

// Skills we offer assessments for
const AVAILABLE_SKILLS = [
    {
        name: 'JavaScript',
        icon: '🟨',
        description: 'Core language fundamentals, closures, async/await, prototypes, and ES6+ features.',
        category: 'Languages'
    },
    {
        name: 'TypeScript',
        icon: '🔷',
        description: 'Type system, generics, utility types, declaration files, and advanced patterns.',
        category: 'Languages'
    },
    {
        name: 'Python',
        icon: '🐍',
        description: 'Data structures, decorators, generators, comprehensions, and Pythonic patterns.',
        category: 'Languages'
    },
    {
        name: 'React',
        icon: '⚛️',
        description: 'Hooks, component patterns, state management, performance optimization, and server components.',
        category: 'Frameworks'
    },
    {
        name: 'Node.js',
        icon: '🟩',
        description: 'Event loop, streams, clustering, security, and backend architecture patterns.',
        category: 'Frameworks'
    },
    {
        name: 'SQL',
        icon: '🗄️',
        description: 'Queries, joins, indexing strategies, transactions, window functions, and optimization.',
        category: 'Data'
    },
    {
        name: 'System Design',
        icon: '🏗️',
        description: 'Scalability, distributed systems, caching, load balancing, and architecture tradeoffs.',
        category: 'Concepts'
    },
    {
        name: 'CSS',
        icon: '🎨',
        description: 'Flexbox, Grid, animations, responsive design, and modern CSS features.',
        category: 'Frontend'
    }
];

// ─── Helper: Call Assessment API ───────────────────────────────

async function callAssessmentAPI(method, endpoint, body = null) {
    const url = `${ASSESSMENT_API_BASE}${endpoint}`;
    const options = {
        method,
        headers: {
            'x-api-key': ASSESSMENT_API_KEY,
            'Content-Type': 'application/json'
        }
    };
    if (body) options.body = JSON.stringify(body);

    const res = await fetch(url, options);
    const data = await res.json();

    if (!res.ok) {
        const error = new Error(data.error || `API call failed: ${res.status}`);
        error.status = res.status;
        error.details = data;
        throw error;
    }

    return data;
}

// ─── API Routes ────────────────────────────────────────────────

/**
 * GET /api/skills — List available skills with real-time availability
 */
app.get('/api/skills', async (req, res) => {
    try {
        // Check each skill's availability against the assessment platform
        const skills = await Promise.all(
            AVAILABLE_SKILLS.map(async (skill) => {
                try {
                    const availability = await callAssessmentAPI(
                        'GET',
                        `/skills/${encodeURIComponent(skill.name)}/availability`
                    );
                    return {
                        ...skill,
                        available: availability.available,
                        totalQuestions: availability.totalQuestions || 0,
                        levelDistribution: availability.levelDistribution || {}
                    };
                } catch {
                    return { ...skill, available: false, totalQuestions: 0, levelDistribution: {} };
                }
            })
        );

        res.json({ skills });
    } catch (err) {
        console.error('Error fetching skills:', err.message);
        // Return skills with unknown availability
        res.json({
            skills: AVAILABLE_SKILLS.map(s => ({ ...s, available: null, totalQuestions: 0 }))
        });
    }
});

/**
 * POST /api/start-assessment — Start assessment + generate launch URL
 *
 * Body: { candidateId: string, skillName: string }
 */
app.post('/api/start-assessment', async (req, res) => {
    try {
        const { candidateId, skillName } = req.body;

        if (!candidateId || !skillName) {
            return res.status(400).json({ error: 'candidateId and skillName are required' });
        }

        // 1. Start the assessment
        console.log(`Starting ${skillName} assessment for candidate: ${candidateId}`);
        const startResult = await callAssessmentAPI('POST', '/assessments', {
            skillName,
            externalCandidateId: candidateId
        });

        const { attemptId } = startResult;
        console.log(`Assessment started: ${attemptId}`);

        // 2. Generate launch token
        const tokenResult = await callAssessmentAPI('POST', `/assessments/${attemptId}/launch-token`);
        console.log(`Launch URL generated, expires at: ${tokenResult.expiresAt}`);

        // 3. Track the active assessment
        activeAssessments.push({
            attemptId,
            candidateId,
            skillName,
            startedAt: new Date().toISOString(),
            status: 'IN_PROGRESS'
        });

        res.json({
            success: true,
            attemptId,
            launchUrl: tokenResult.launchUrl,
            expiresAt: tokenResult.expiresAt
        });
    } catch (err) {
        console.error('Error starting assessment:', err.message);
        res.status(err.status || 500).json({
            error: err.message,
            details: err.details
        });
    }
});

/**
 * GET /api/results — Get all received assessment results
 */
app.get('/api/results', (req, res) => {
    res.json({
        results: assessmentResults,
        activeAssessments: activeAssessments.filter(a => a.status === 'IN_PROGRESS')
    });
});

// ─── Webhook Handler ───────────────────────────────────────────

/**
 * POST /webhooks/assessment — Receives results when a candidate completes
 */
app.post('/webhooks/assessment', express.raw({ type: 'application/json' }), (req, res) => {
    const rawBody = typeof req.body === 'string' ? req.body : req.body.toString();
    const signature = req.headers['x-webhook-signature'];
    const timestamp = req.headers['x-webhook-timestamp'];

    console.log('\n━━━ Webhook Received ━━━');

    // Verify signature
    if (signature && WEBHOOK_SECRET !== 'dev-webhook-secret-min-16') {
        try {
            const expected = crypto
                .createHmac('sha256', WEBHOOK_SECRET)
                .update(`${timestamp}.${rawBody}`)
                .digest('hex');

            const expectedSig = `sha256=${expected}`;
            if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
                console.error('⚠️  Invalid webhook signature!');
                return res.status(401).json({ error: 'Invalid signature' });
            }
            console.log('✅  Signature verified');
        } catch (err) {
            console.error('Signature verification error:', err.message);
        }
    } else {
        console.log('⚠️  Skipping signature verification (dev mode)');
    }

    try {
        const payload = JSON.parse(rawBody);

        console.log(`📋  Event: ${payload.event}`);
        console.log(`👤  Candidate: ${payload.externalCandidateId}`);
        console.log(`📝  Skill: ${payload.skillName}`);
        console.log(`🏆  Level: ${payload.result?.levelLabel} (${payload.result?.accuracyPercent}%)`);
        console.log(`🛡️  Proctoring: ${payload.proctoring?.status || 'N/A'}`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━\n');

        // Store the result
        assessmentResults.unshift({
            ...payload,
            receivedAt: new Date().toISOString()
        });

        // Update active assessment status
        const active = activeAssessments.find(a => a.attemptId === payload.attemptId);
        if (active) {
            active.status = 'COMPLETED';
        }

        res.status(200).json({ received: true });
    } catch (err) {
        console.error('Failed to process webhook:', err.message);
        res.status(400).json({ error: 'Invalid payload' });
    }
});

// ─── Start Server ──────────────────────────────────────────────

app.listen(PORT, () => {
    console.log(`\n╔══════════════════════════════════════════════════════╗`);
    console.log(`║  Assessment Integration Sample                       ║`);
    console.log(`╠══════════════════════════════════════════════════════╣`);
    console.log(`║  App:       http://localhost:${PORT}                    ║`);
    console.log(`║  API Base:  ${ASSESSMENT_API_BASE.padEnd(40)}║`);
    console.log(`║  API Key:   ${ASSESSMENT_API_KEY ? '✅ Configured' : '❌ Not set — see .env.example'.padEnd(40)}║`);
    console.log(`║  Webhook:   http://localhost:${PORT}/webhooks/assessment ║`);
    console.log(`╚══════════════════════════════════════════════════════╝\n`);
});
