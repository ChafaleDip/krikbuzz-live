import type {
  Ball,
  InningsScorecard,
  Match,
  MatchFactSheet,
  Scorecard,
} from './types.js';
import type { Config } from './config.js';
import { getActiveLlmProvider } from './config.js';

export type AiConfig = Pick<
  Config,
  | 'geminiApiKey'
  | 'geminiModel'
  | 'groqApiKey'
  | 'groqModel'
  | 'openaiApiKey'
  | 'openaiBaseUrl'
  | 'openaiModel'
>;

export interface LlmCallOptions {
  system?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

/**
 * Provider-agnostic LLM helper supporting Gemini, Groq, and OpenAI/OpenRouter.
 * Returns null if no API key is configured or if the call times out / fails.
 */
export async function callLlmText(
  prompt: string,
  aiConfig: AiConfig,
  options: LlmCallOptions = {}
): Promise<string | null> {
  const timeoutMs = options.timeoutMs ?? 4500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (aiConfig.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        aiConfig.geminiModel
      )}:generateContent?key=${encodeURIComponent(aiConfig.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          ...(options.system
            ? { systemInstruction: { parts: [{ text: options.system }] } }
            : {}),
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: options.temperature ?? 0.3,
            maxOutputTokens: options.maxTokens ?? 180,
          },
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
    }

    const endpoint = aiConfig.groqApiKey
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : aiConfig.openaiApiKey
        ? `${aiConfig.openaiBaseUrl.replace(/\/$/, '')}/chat/completions`
        : null;
    const apiKey = aiConfig.groqApiKey ?? aiConfig.openaiApiKey;
    const model = aiConfig.groqApiKey ? aiConfig.groqModel : aiConfig.openaiModel;

    if (!endpoint || !apiKey) return null;

    const messages: Array<{ role: string; content: string }> = [];
    if (options.system) messages.push({ role: 'system', content: options.system });
    messages.push({ role: 'user', content: prompt });

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.3,
        max_tokens: options.maxTokens ?? 180,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================
// M6(a): One-line grounded commentary per ball (never blocks feed)
// ============================================================

export function buildDeterministicCommentary(
  ball: Ball,
  scorecard: Scorecard
): string {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  const score = `${scorecard.active.battingTeamCode} ${scorecard.active.runs}/${scorecard.active.wickets}`;
  const v = ball.seq % 4;

  if (ball.wicket) {
    const type = ball.wicketType ?? 'out';
    const lines = [
      `WICKET! ${ball.bowler} removes ${ball.dismissedBatter ?? ball.batter} (${type}) on ${overLabel}! ${score}.`,
      `BIG BLOW! ${ball.dismissedBatter ?? ball.batter} departs (${type}) off ${ball.bowler}. Score moves to ${score}.`,
      `OUT! ${ball.bowler} strikes — ${ball.dismissedBatter ?? ball.batter} is ${type}! ${score}.`,
      `TIMBER / BREAKTHROUGH! ${ball.bowler} gets ${ball.dismissedBatter ?? ball.batter} (${type}). ${score}.`,
    ];
    return lines[v];
  }

  if (ball.extraType === 'wide') {
    return `${overLabel} ${ball.bowler} to ${ball.batter}: WIDE! ${ball.extras} extra run${ball.extras > 1 ? 's' : ''} added. ${score}.`;
  }

  if (ball.extraType === 'noball') {
    const batNote = ball.runs > 0 ? ` and ${ball.runs} off the bat` : '';
    return `${overLabel} ${ball.bowler} to ${ball.batter}: NO BALL! ${ball.extras} extra${batNote}. ${score}.`;
  }

  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return `${overLabel} ${ball.bowler} to ${ball.batter}: ${ball.extras} ${ball.extraType === 'bye' ? 'bye' : 'leg-bye'} taken. ${score}.`;
  }

  if (ball.runs === 6) {
    const lines = [
      `SIX! ${ball.batter} launches ${ball.bowler} into the stands! ${score}.`,
      `MASSIVE! ${ball.batter} clears the rope off ${ball.bowler} for 6! ${score}.`,
      `MAXIMUM! ${ball.batter} times ${ball.bowler} cleanly for 6 runs! ${score}.`,
      `OUT OF HERE! ${ball.batter} deposits ${ball.bowler} over the fence for SIX! ${score}.`,
    ];
    return lines[v];
  }

  if (ball.runs === 4) {
    const lines = [
      `FOUR! ${ball.batter} finds the gap off ${ball.bowler} for a boundary! ${score}.`,
      `CRACKING SHOT! ${ball.batter} sends ${ball.bowler} racing to the rope for 4! ${score}.`,
      `BOUNDARY! Clean stroke from ${ball.batter} off ${ball.bowler} for 4 runs. ${score}.`,
      `SHOT! ${ball.batter} pierces the field off ${ball.bowler} for FOUR! ${score}.`,
    ];
    return lines[v];
  }

  if (ball.runs === 0) {
    const lines = [
      `${overLabel} ${ball.bowler} to ${ball.batter}: Dot ball, tight line from ${ball.bowler}. ${score}.`,
      `${overLabel} ${ball.bowler} to ${ball.batter}: No run, good discipline here. ${score}.`,
      `${overLabel} ${ball.bowler} to ${ball.batter}: Defended solidly, dot ball. ${score}.`,
      `${overLabel} ${ball.bowler} to ${ball.batter}: Quiet delivery, no run scored. ${score}.`,
    ];
    return lines[v];
  }

  const runWord = ball.runs === 1 ? 'single' : `${ball.runs} runs`;
  return `${overLabel} ${ball.bowler} to ${ball.batter}: ${ball.runs} run${ball.runs > 1 ? 's' : ''} — smart ${runWord} to keep the board ticking. ${score}.`;
}

export async function generateBallCommentary(
  ball: Ball,
  scorecard: Scorecard,
  match: Match,
  aiConfig: AiConfig
): Promise<{ text: string; source: string }> {
  const fallback = buildDeterministicCommentary(ball, scorecard);
  const hasLlm = Boolean(
    aiConfig.geminiApiKey || aiConfig.groqApiKey || aiConfig.openaiApiKey
  );
  if (!hasLlm) {
    return { text: fallback, source: 'grounded-engine' };
  }

  const payload = {
    match: match.title,
    over: `${ball.over - 1}.${ball.ballInOver}`,
    bowler: ball.bowler,
    batter: ball.batter,
    runsOffBat: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRunsThisBall: ball.totalRuns,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    teamScore: `${scorecard.active.battingTeamCode} ${scorecard.active.runs}/${scorecard.active.wickets}`,
    overs: scorecard.active.overs,
  };

  const llmText = await callLlmText(
    `Write EXACTLY ONE vivid cricket commentary sentence (max 22 words) strictly from this delivery JSON. Do not invent field positions, ball speeds, crowd sizes, or stats not in the JSON.\n${JSON.stringify(payload)}`,
    aiConfig,
    {
      system:
        'You are a concise cricket commentator. Use ONLY facts present in the JSON. Never fabricate numbers.',
      temperature: 0.4,
      maxTokens: 55,
      timeoutMs: 3500,
    }
  );

  if (!llmText) {
    return { text: fallback, source: 'grounded-engine' };
  }

  const oneLine = llmText.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
  // Verify numeric grounding on commentary too
  const allowedNumbers = extractAllowedNumbers(payload);
  if (!areNumbersGrounded(oneLine, allowedNumbers)) {
    return { text: fallback, source: 'grounded-engine' };
  }

  return { text: oneLine, source: getActiveLlmProvider(aiConfig as Config) };
}

// ============================================================
// M6(b): Grounded "Ask the match" with numeric hallucination guard
// ============================================================

export function extractAllowedNumbers(data: unknown): Set<string> {
  const numbers = new Set<string>(['0', '1', '2', '3', '4', '5', '6']);
  const text = JSON.stringify(data);
  const matches = text.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const m of matches) {
    numbers.add(m);
    // Also allow integer part and normalized trailing-zero decimal representations
    const n = Number(m);
    if (Number.isFinite(n)) {
      numbers.add(String(n));
      if (Number.isInteger(n)) {
        numbers.add(n.toFixed(1));
        numbers.add(n.toFixed(2));
      } else {
        numbers.add(n.toFixed(1));
        numbers.add(n.toFixed(2));
      }
    }
  }
  return numbers;
}

export function areNumbersGrounded(
  answer: string,
  allowedNumbers: Set<string>
): boolean {
  const found = answer.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const token of found) {
    const normalized = String(Number(token));
    if (allowedNumbers.has(token) || allowedNumbers.has(normalized)) {
      continue;
    }
    return false;
  }
  return true;
}

const OUT_OF_SCOPE_PATTERNS: Array<{ pattern: RegExp; topic: string }> = [
  { pattern: /\b(weather|rain|temperature|humidity|forecast|pitch report|dew)\b/i, topic: 'weather or pitch conditions' },
  { pattern: /\b(ticket|price|cost|buy|seat|capacity|parking)\b/i, topic: 'tickets or stadium pricing' },
  { pattern: /\b(salary|net worth|contract|auction|price|crore|million|income|earning)\b/i, topic: 'player salaries or auction values' },
  { pattern: /\b(umpire|referee|commentator|broadcast|channel|tv|streaming)\b/i, topic: 'match officials or broadcast info' },
  { pattern: /\b(world cup|ipl|history|career|all[- ]time|last year|previous match|head to head|ranking|icc)\b/i, topic: 'historical or career statistics outside this live match' },
  { pattern: /\b(wife|age|height|birthday|girlfriend|married|born|coach|owner)\b/i, topic: 'personal player details or staff' },
  { pattern: /\b(predict the winner|who will win|guarantee|betting|odds|fixed|next match|tomorrow)\b/i, topic: 'future predictions or betting odds' },
  { pattern: /\b(speed|kmph|mph|pace|spin turn|drs|hawk[- ]?eye|ultraedge|snicko|distance|meters|metres|feet)\b/i, topic: 'ball-tracking telemetry (speed, DRS, shot distance)' },
];

export function answerFromFactSheet(
  question: string,
  fact: MatchFactSheet
): { answer: string; refused: boolean } {
  const q = question.trim().toLowerCase();

  if (!q) {
    return {
      answer: 'Please ask a question about the live match, such as the score, top scorer, best bowler, boundaries, or recent balls.',
      refused: true,
    };
  }

  for (const rule of OUT_OF_SCOPE_PATTERNS) {
    if (rule.pattern.test(q)) {
      return {
        answer: `I cannot answer questions about ${rule.topic} because that data is not recorded in our match store. I can answer from live stored ball data: score, run rate, top scorer, best bowler, boundaries, extras, fall of wickets, partnerships, and recent deliveries.`,
        refused: true,
      };
    }
  }

  if (fact.totalBallsBowled === 0) {
    return {
      answer: `No balls have been bowled yet in ${fact.title} at ${fact.venue}. ${fact.toss}.`,
      refused: false,
    };
  }

  // Top scorer / highest runs / leading batter
  if (/(top\s*scor|highest\s*scor|leading\s*run|most\s*run|best\s*bat|orange\s*cap)/.test(q)) {
    const ts = fact.topScorer;
    if (!ts) {
      return { answer: 'No batting stats are recorded yet.', refused: false };
    }
    return {
      answer: `Top scorer: ${ts.name} (${ts.team}) with ${ts.runs} runs off ${ts.balls} balls (${ts.fours} fours, ${ts.sixes} sixes, SR ${ts.strikeRate}).`,
      refused: false,
    };
  }

  // Best bowler / most wickets / leading wicket-taker
  if (/(best\s*bowl|most\s*wicket|top\s*wicket|leading\s*wicket|purple\s*cap|highest\s*wicket)/.test(q)) {
    const bb = fact.bestBowler;
    if (!bb) {
      return { answer: 'No bowling stats are recorded yet.', refused: false };
    }
    return {
      answer: `Best bowler: ${bb.name} (${bb.team}) with ${bb.wickets} wicket${bb.wickets === 1 ? '' : 's'} for ${bb.runs} runs in ${bb.overs} overs (economy ${bb.economy}).`,
      refused: false,
    };
  }

  // Specific player lookup (match any batter or bowler name or surname)
  for (const inn of fact.innings) {
    for (const b of inn.batters) {
      const parts = b.name.toLowerCase().split(' ');
      const fullMatch = q.includes(b.name.toLowerCase());
      const lastMatch = parts.length > 1 && parts[parts.length - 1].length >= 4 && new RegExp(`\\b${parts[parts.length - 1]}\\b`, 'i').test(q);
      if ((fullMatch || lastMatch) && !/(bowl|wicket.*by|over.*by|econ)/.test(q)) {
        const status = b.out ? b.dismissal ?? 'out' : 'not out';
        return {
          answer: `${b.name} (${inn.battingTeam}): ${b.runs} runs off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes, SR ${b.strikeRate}) — ${status}.`,
          refused: false,
        };
      }
    }
    for (const bw of inn.bowlers) {
      const parts = bw.name.toLowerCase().split(' ');
      const fullMatch = q.includes(bw.name.toLowerCase());
      const lastMatch = parts.length > 1 && parts[parts.length - 1].length >= 4 && new RegExp(`\\b${parts[parts.length - 1]}\\b`, 'i').test(q);
      if (fullMatch || lastMatch) {
        return {
          answer: `${bw.name} (${inn.bowlingTeam}): ${bw.overs} overs, ${bw.maidens} maidens, ${bw.runs} runs, ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} (economy ${bw.economy}).`,
          refused: false,
        };
      }
    }
  }

  // Highest / lowest / expensive over
  if (/(highest|most\s*expensive|biggest|best)\s*over/.test(q) && fact.highestOver) {
    return {
      answer: `The highest-scoring over so far is innings ${fact.highestOver.innings}, over ${fact.highestOver.over} with ${fact.highestOver.runs} runs.`,
      refused: false,
    };
  }
  if (/(lowest|cheapest|tightest|best\s*bowling)\s*over/.test(q) && fact.lowestCompletedOver) {
    return {
      answer: `The lowest completed over so far is innings ${fact.lowestCompletedOver.innings}, over ${fact.lowestCompletedOver.over} with ${fact.lowestCompletedOver.runs} runs.`,
      refused: false,
    };
  }

  // Sixes / fours / boundaries
  if (/(six|6s|maximum)/.test(q) && !/four|4s|boundar/.test(q)) {
    return {
      answer: `There have been ${fact.totalSixes} six${fact.totalSixes === 1 ? '' : 'es'} hit in this match so far.`,
      refused: false,
    };
  }
  if (/(four|4s)/.test(q) && !/six|6s/.test(q)) {
    return {
      answer: `There have been ${fact.totalFours} four${fact.totalFours === 1 ? '' : 's'} hit in this match so far.`,
      refused: false,
    };
  }
  if (/(boundar)/.test(q)) {
    return {
      answer: `Total boundaries so far: ${fact.totalFours} fours and ${fact.totalSixes} sixes (${fact.totalFours + fact.totalSixes} total).`,
      refused: false,
    };
  }

  // Extras
  if (/(extra|wide|no[\s-]?ball|bye)/.test(q)) {
    const details = fact.innings.map(
      (i) =>
        `${i.battingTeam}: ${i.extras.total} extras (${i.extras.wides} Wd, ${i.extras.noBalls} Nb, ${i.extras.byes} B, ${i.extras.legByes} Lb)`
    );
    return { answer: details.join(' | '), refused: false };
  }

  // Partnership
  if (/partnership/.test(q)) {
    const active = fact.innings[fact.innings.length - 1];
    if (!active) return { answer: 'No active partnership data yet.', refused: false };
    const p = active.currentPartnership;
    return {
      answer: `Current partnership (${active.battingTeam}): ${p.runs} runs off ${p.balls} legal balls between ${p.batter1} and ${p.batter2}.`,
      refused: false,
    };
  }

  // Fall of wickets
  if (/(fall of wicket|fow|who got out|dismissal|wickets? fallen)/.test(q)) {
    const active = fact.innings[fact.innings.length - 1];
    if (!active || active.fallOfWickets.length === 0) {
      return { answer: 'No wickets have fallen in the current innings yet.', refused: false };
    }
    const list = active.fallOfWickets
      .map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs} ov, ${f.wicketType})`)
      .join('; ');
    return { answer: `Fall of wickets (${active.battingTeam}): ${list}.`, refused: false };
  }

  // Last ball / recent ball
  if (/(last ball|previous ball|latest ball|just happened|recent ball)/.test(q) && fact.lastBall) {
    const lb = fact.lastBall;
    const outcome = lb.wicket
      ? `WICKET (${lb.wicketType ?? 'out'})`
      : lb.extraType
        ? `${lb.extraType} (${lb.totalRuns} total runs)`
        : `${lb.runs} run${lb.runs === 1 ? '' : 's'}`;
    return {
      answer: `Last ball (seq ${lb.seq}, over ${lb.over - 1}.${lb.ballInOver}): ${lb.bowler} to ${lb.batter} — ${outcome}. Score: ${fact.scoreSummary}.`,
      refused: false,
    };
  }

  // Target / equation / need / chase
  if (/(target|need|required|rrr|chase|equation|remaining)/.test(q)) {
    if (fact.target === null) {
      return {
        answer: `The first innings is still in progress (${fact.scoreSummary}), so no target has been set yet.`,
        refused: false,
      };
    }
    if (fact.resultText) {
      return { answer: `${fact.resultText}. Target was ${fact.target}. ${fact.scoreSummary}.`, refused: false };
    }
    return {
      answer: `Target is ${fact.target}. Needed: ${fact.runsNeeded} runs from ${fact.ballsRemaining} legal balls (RRR ${fact.requiredRunRate}).`,
      refused: false,
    };
  }

  // Toss / venue / teams
  if (/(toss|who won the toss)/.test(q)) {
    return { answer: `${fact.toss}.`, refused: false };
  }
  if (/(venue|stadium|where|ground|playing)/.test(q)) {
    return { answer: `${fact.title} is being played at ${fact.venue} (${fact.format}).`, refused: false };
  }

  // Innings summary
  if (/(summary|highlight|recap|innings)/.test(q) && fact.inningsSummaries.length > 0) {
    const latest = fact.inningsSummaries[fact.inningsSummaries.length - 1];
    return {
      answer: `Innings ${latest.innings} summary: ${latest.summary} Highlights: ${latest.highlights.join(' • ')}`,
      refused: false,
    };
  }

  // Dot balls
  if (/dot/.test(q)) {
    const totalDots = fact.innings.reduce((acc, i) => acc + i.dotBalls, 0);
    return { answer: `There have been ${totalDots} dot balls bowled in this match so far.`, refused: false };
  }

  // General score / run rate / wickets / overs / match status
  if (/(score|run\s*rate|\brr\b|over|wicket|status|winning|who is winning|update|summary|how is|what happened)/.test(q)) {
    const extra = fact.resultText
      ? ` Result: ${fact.resultText}.`
      : fact.target !== null
        ? ` Target: ${fact.target} (need ${fact.runsNeeded} off ${fact.ballsRemaining} balls, RRR ${fact.requiredRunRate}).`
        : '';
    return {
      answer: `${fact.title} (${fact.venue}): ${fact.scoreSummary}.${extra}`,
      refused: false,
    };
  }

  // Unknown question -> safely refuse instead of hallucinating!
  return {
    answer: `I don't have enough information in the stored match data to answer "${question.trim()}". I can only answer verified facts from this live match (${fact.scoreSummary}), such as top scorer, best bowler, boundaries, extras, partnerships, fall of wickets, last ball, target, or venue.`,
    refused: true,
  };
}

export async function askTheMatch(
  question: string,
  factSheet: MatchFactSheet,
  aiConfig: AiConfig
): Promise<{
  answer: string;
  grounded: boolean;
  refused: boolean;
  source: string;
  sources: string[];
}> {
  const sources = [
    `match:${factSheet.matchId}`,
    `cycle:${factSheet.cycle}`,
    `balls:${factSheet.totalBallsBowled}`,
  ];

  // Always check out-of-scope guardrails BEFORE calling LLM
  const detResult = answerFromFactSheet(question, factSheet);
  const isOutOfScope = OUT_OF_SCOPE_PATTERNS.some((r) => r.pattern.test(question));
  if (isOutOfScope) {
    return {
      answer: detResult.answer,
      grounded: true,
      refused: true,
      source: 'guardrail-refusal',
      sources,
    };
  }

  const hasLlm = Boolean(
    aiConfig.geminiApiKey || aiConfig.groqApiKey || aiConfig.openaiApiKey
  );
  if (!hasLlm) {
    return {
      answer: detResult.answer,
      grounded: true,
      refused: detResult.refused,
      source: 'verified-engine',
      sources,
    };
  }

  const systemPrompt = [
    'You are Krikbuzz Live Match Analyst.',
    'STRICT RULES:',
    '1. Answer ONLY using the JSON fact sheet provided by the user.',
    '2. NEVER invent, estimate, or extrapolate any number, stat, player detail, weather, or historical fact.',
    '3. If the JSON does not contain the answer, politely refuse and state what live match stats you can answer.',
    '4. Keep the answer concise (1-3 sentences) and cite exact figures from the JSON.',
  ].join('\n');

  const llmAnswer = await callLlmText(
    `Match Fact Sheet JSON:\n${JSON.stringify(factSheet)}\n\nQuestion: ${question}`,
    aiConfig,
    {
      system: systemPrompt,
      temperature: 0,
      maxTokens: 160,
      timeoutMs: 5000,
    }
  );

  if (!llmAnswer) {
    return {
      answer: detResult.answer,
      grounded: true,
      refused: detResult.refused,
      source: 'verified-engine',
      sources,
    };
  }

  // Post-generation numeric grounding guard!
  const allowedNumbers = extractAllowedNumbers(factSheet);
  if (!areNumbersGrounded(llmAnswer, allowedNumbers)) {
    return {
      answer: detResult.answer,
      grounded: true,
      refused: detResult.refused,
      source: 'verified-engine-guardrail',
      sources,
    };
  }

  return {
    answer: llmAnswer,
    grounded: true,
    refused: false,
    source: getActiveLlmProvider(aiConfig as Config),
    sources,
  };
}

// ============================================================
// G2: AI Innings Summary with 3 highlights when an innings ends
// ============================================================

export function buildDeterministicInningsSummary(
  inningsScorecard: InningsScorecard
): { summary: string; highlights: string[] } {
  const topBatter = [...inningsScorecard.batters].sort((a, b) => b.runs - a.runs)[0];
  const topBowler = [...inningsScorecard.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.economy - b.economy
  )[0];
  const biggestOver = [...inningsScorecard.overSummaries].sort(
    (a, b) => b.runs - a.runs
  )[0];

  const summary = `${inningsScorecard.battingTeam} finished innings ${inningsScorecard.innings} on ${inningsScorecard.runs}/${inningsScorecard.wickets} in ${inningsScorecard.overs} overs (RR ${inningsScorecard.runRate}).`;

  const highlights: string[] = [];
  if (topBatter) {
    highlights.push(
      `Top knock: ${topBatter.name} scored ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours}×4, ${topBatter.sixes}×6, SR ${topBatter.strikeRate}).`
    );
  }
  if (topBowler) {
    highlights.push(
      `Pick of the bowlers: ${topBowler.name} returned ${topBowler.wickets}/${topBowler.runs} in ${topBowler.overs} overs (Econ ${topBowler.economy}).`
    );
  }
  if (biggestOver) {
    highlights.push(
      `Momentum swing: Over ${biggestOver.over} yielded ${biggestOver.runs} runs (${inningsScorecard.fours} fours, ${inningsScorecard.sixes} sixes total in innings).`
    );
  }

  while (highlights.length < 3) {
    highlights.push(
      `Extras contributed ${inningsScorecard.extras.total} runs alongside ${inningsScorecard.dotBalls} dot balls.`
    );
  }

  return { summary, highlights: highlights.slice(0, 3) };
}

export async function generateInningsSummary(
  match: Match,
  inningsScorecard: InningsScorecard,
  aiConfig: AiConfig
): Promise<{ summary: string; highlights: string[]; source: string }> {
  const fallback = buildDeterministicInningsSummary(inningsScorecard);
  const hasLlm = Boolean(
    aiConfig.geminiApiKey || aiConfig.groqApiKey || aiConfig.openaiApiKey
  );
  if (!hasLlm) {
    return { ...fallback, source: 'grounded-engine' };
  }

  const factData = {
    match: match.title,
    innings: inningsScorecard.innings,
    battingTeam: inningsScorecard.battingTeam,
    bowlingTeam: inningsScorecard.bowlingTeam,
    runs: inningsScorecard.runs,
    wickets: inningsScorecard.wickets,
    overs: inningsScorecard.overs,
    runRate: inningsScorecard.runRate,
    fours: inningsScorecard.fours,
    sixes: inningsScorecard.sixes,
    extras: inningsScorecard.extras.total,
    batters: inningsScorecard.batters.slice(0, 6),
    bowlers: inningsScorecard.bowlers.slice(0, 6),
    overRuns: inningsScorecard.overSummaries.map((o) => ({
      over: o.over,
      runs: o.runs,
      wickets: o.wickets,
    })),
  };

  const raw = await callLlmText(
    `Return ONLY valid JSON: {"summary": "1 concise sentence", "highlights": ["highlight 1", "highlight 2", "highlight 3"]}. Use ONLY numbers in this JSON:\n${JSON.stringify(factData)}`,
    aiConfig,
    {
      system: 'You summarize cricket innings strictly from provided JSON. No invented stats.',
      temperature: 0.2,
      maxTokens: 220,
      timeoutMs: 5000,
    }
  );

  if (!raw) return { ...fallback, source: 'grounded-engine' };

  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { ...fallback, source: 'grounded-engine' };
    const parsed = JSON.parse(jsonMatch[0]) as {
      summary?: string;
      highlights?: string[];
    };
    if (
      !parsed.summary ||
      !Array.isArray(parsed.highlights) ||
      parsed.highlights.length < 3
    ) {
      return { ...fallback, source: 'grounded-engine' };
    }
    const allowed = extractAllowedNumbers(factData);
    const combined = `${parsed.summary} ${parsed.highlights.slice(0, 3).join(' ')}`;
    if (!areNumbersGrounded(combined, allowed)) {
      return { ...fallback, source: 'grounded-engine' };
    }
    return {
      summary: parsed.summary,
      highlights: parsed.highlights.slice(0, 3),
      source: getActiveLlmProvider(aiConfig as Config),
    };
  } catch {
    return { ...fallback, source: 'grounded-engine' };
  }
}
