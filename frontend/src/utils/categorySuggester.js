import { GRIEVANCE_CATEGORIES } from '../data/sampleGrievances.js'

/**
 * Semantic grievance templates with suggested titles, categories, concept phrases,
 * and fuzzy-matchable stems/synonyms (including regional/conversational terms).
 */
const SUGGESTION_TEMPLATES = [
  {
    category: 'Electricity',
    titles: [
      'Electricity supply interruption',
      'Streetlight outage and dark road at night',
    ],
    phrases: [
      /\b(current\s+gone|no\s+current|power\s+gone|no\s+power|power\s+cut|power\s+outage|blackout|load\s+shedding)\b/i,
      /\b(no\s+electricity|electricity\s+cut|street\s*lights?\s+not\s+working|dark\s+at\s+night)\b/i,
    ],
    terms: ['electricity', 'current', 'power', 'voltage', 'transformer', 'streetlight', 'electric', 'wire', 'pole', 'outage', 'blackout', 'dark'],
  },
  {
    category: 'Roads and Infrastructure',
    titles: [
      'Road potholes and damaged road surface',
      'Road maintenance and repair request',
    ],
    phrases: [
      /\b(road\s+holes?|holes?\s+(on|in)\s+(the\s+)?road|potholes?|damaged\s+road|broken\s+road|bad\s+road|no\s+proper\s+road|unpaved)\b/i,
    ],
    terms: ['road', 'pothole', 'potholes', 'hole', 'holes', 'highway', 'footpath', 'pavement', 'bridge', 'flyover', 'asphalt', 'culvert', 'repair'],
  },
  {
    category: 'Water Supply',
    titles: [
      'Irregular drinking water supply',
      'Water pipeline leakage and contamination',
    ],
    phrases: [
      /\b(water\s+not\s+coming|not\s+receiving\s+water|no\s+(drinking\s+)?water|taps?\s+(are\s+)?(completely\s+)?dry|water\s+shortage|water\s+supply)\b/i,
    ],
    terms: ['water', 'drinking', 'tap', 'taps', 'pipeline', 'tanker', 'borewell', 'shortage', 'supply', 'dry'],
  },
  {
    category: 'Sanitation and Waste Management',
    titles: [
      'Improper waste collection and disposal',
      'Overflowing garbage bins in locality',
    ],
    phrases: [
      /\b(garbage\s+everywhere|collect\s+(the\s+)?(waste|garbage|trash)|overflowing\s+(garbage|bin|bins)|bins?\s+overflow)\b/i,
    ],
    terms: ['garbage', 'waste', 'trash', 'rubbish', 'litter', 'dustbin', 'bin', 'sanitation', 'sweeping', 'dump', 'stink', 'filth'],
  },
  {
    category: 'Drainage',
    titles: [
      'Overflowing drainage and sewage',
      'Blocked storm water drain and waterlogging',
    ],
    phrases: [
      /\b(drain\s+water\s+on\s+street|open\s+sewage|sewage\s+flow|rain\s*water\b.*\baccumulat|water\s*logging|blocked\s+drain)\b/i,
    ],
    terms: ['drain', 'drainage', 'sewage', 'sewer', 'manhole', 'gutter', 'waterlogging', 'stagnant', 'overflowing'],
  },
  {
    category: 'Education',
    titles: [
      'Shortage of teachers in government school',
      'Inadequate facilities in government school',
    ],
    phrases: [
      /\b(no\s+teachers?\s+in\s+school|teachers?\s+(are\s+)?absent|attend\s+classes|lacks?\s+teachers?|government\s+school)\b/i,
    ],
    terms: ['school', 'teacher', 'teachers', 'classroom', 'student', 'students', 'college', 'education', 'classes', 'midday', 'textbook'],
  },
  {
    category: 'Healthcare',
    titles: [
      'Shortage of medicines at government hospital',
      'Inadequate medical services at health centre',
    ],
    phrases: [
      /\b(hospital\s+no\s+tablets|medicines?\s+(are\s+)?unavailable|lacks?\s+medicines?|patients?\s+sent\s+home)\b/i,
    ],
    terms: ['hospital', 'medicine', 'medicines', 'tablet', 'tablets', 'doctor', 'doctors', 'clinic', 'nurse', 'ambulance', 'patient', 'healthcare', 'phc'],
  },
  {
    category: 'Social Welfare',
    titles: [
      'Delay in pension payment',
      'Welfare scheme or ration card issue',
    ],
    phrases: [
      /\b(pension\s+(has\s+)?not\s+(been\s+)?credited|pension\s+not\s+received|monthly\s+pension|ration\s+card)\b/i,
    ],
    terms: ['pension', 'welfare', 'ration', 'subsidy', 'scholarship', 'widow', 'allowance', 'credited', 'benefit'],
  },
  {
    category: 'Corruption',
    titles: [
      'Bribery or corruption complaint',
      'Misconduct or illegal fee demand by official',
    ],
    phrases: [
      /\b(officer\s+asking\s+money|demanding\s+money|asking\s+(for\s+)?money|bribe\s+demanded|money\s+to\s+approve)\b/i,
    ],
    terms: ['bribe', 'bribery', 'corruption', 'corrupt', 'kickback', 'extortion', 'demanding', 'money'],
  },
  {
    category: 'Public Transport',
    titles: [
      'Damaged public bus stop or shelter',
      'Irregular public bus service on route',
    ],
    phrases: [/\b(bus\s+stop|bus\s+shelter|public\s+bus|no\s+bus)\b/i],
    terms: ['bus', 'transport', 'metro', 'train', 'shelter', 'route', 'stop'],
  },
  {
    category: 'Public Safety',
    titles: [
      'Public safety and street security concern',
      'Stray animal or CCTV surveillance issue',
    ],
    phrases: [/\b(stray\s+dogs?|unsafe\s+area|street\s+crime|eve\s+teasing)\b/i],
    terms: ['safety', 'crime', 'theft', 'harassment', 'police', 'cctv', 'stray', 'fire', 'security'],
  },
]

function levenshtein(a, b) {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 0; i <= m; i += 1) dp[i][0] = i
  for (let j = 0; j <= n; j += 1) dp[0][j] = j
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
    }
  }
  return dp[m][n]
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
}

function tokenMatchesTerm(token, term) {
  if (token === term) return 1
  if (token.length >= 4 && term.startsWith(token)) return 0.85
  if (term.length >= 4 && token.startsWith(term)) return 0.85
  if (token.length >= 5 && term.length >= 5) {
    const dist = levenshtein(token, term)
    if (dist <= 1) return 0.8
    if (dist <= 2 && token.length >= 7) return 0.65
  }
  return 0
}

function scoreTemplate(template, titleText, descText) {
  let score = 0
  const titleTokens = tokenize(titleText)
  const descTokens = tokenize(descText)

  for (const re of template.phrases) {
    if (re.test(titleText)) score += 5
    else if (descText && re.test(descText)) score += 2.5
  }

  for (const token of titleTokens) {
    let best = 0
    for (const term of template.terms) {
      best = Math.max(best, tokenMatchesTerm(token, term))
    }
    score += best * 2.2
  }

  for (const token of descTokens) {
    let best = 0
    for (const term of template.terms) {
      best = Math.max(best, tokenMatchesTerm(token, term))
    }
    score += best * 0.9
  }

  return score
}

/**
 * Classifies grievance text and returns ranked clickable title + category suggestions.
 */
export function classifyGrievanceSuggestions(titleText, descriptionText = '') {
  const trimmedTitle = (titleText || '').trim()
  const trimmedDesc = (descriptionText || '').trim()

  if (trimmedTitle.length < 3 && trimmedDesc.length < 10) {
    return { status: 'too_short', category: '', suggestions: [], confidence: 0 }
  }

  const scored = SUGGESTION_TEMPLATES.filter((tpl) =>
    GRIEVANCE_CATEGORIES.includes(tpl.category)
  )
    .map((tpl) => ({
      template: tpl,
      score: scoreTemplate(tpl, trimmedTitle, trimmedDesc),
    }))
    .filter((entry) => entry.score >= 1.5)
    .sort((a, b) => b.score - a.score)

  if (scored.length === 0) {
    return { status: 'unclear', category: '', suggestions: [], confidence: 0 }
  }

  const top = scored[0]
  const confidence = Math.min(0.98, Number((top.score / (top.score + 2.5)).toFixed(2)))

  if (confidence < 0.35) {
    return { status: 'unclear', category: '', suggestions: [], confidence }
  }

  const suggestions = []
  for (const title of top.template.titles) {
    suggestions.push({
      title,
      category: top.template.category,
      confidence,
    })
  }

  // If a second distinct category also scored strongly, include its primary title
  if (scored.length > 1 && scored[1].score >= top.score * 0.65 && suggestions.length < 3) {
    suggestions.push({
      title: scored[1].template.titles[0],
      category: scored[1].template.category,
      confidence: Math.min(0.95, Number((scored[1].score / (scored[1].score + 2.5)).toFixed(2))),
    })
  }

  return {
    status: 'suggested',
    category: top.template.category,
    confidence,
    suggestions: suggestions.slice(0, 3),
  }
}

export function classifyGrievanceIntent(titleText, descriptionText = '') {
  const res = classifyGrievanceSuggestions(titleText, descriptionText)
  return { status: res.status, category: res.category, confidence: res.confidence }
}
