export const GRIEVANCE_CATEGORIES = [
  'Water Supply',
  'Drainage',
  'Roads and Infrastructure',
  'Electricity',
  'Sanitation and Waste Management',
  'Healthcare',
  'Education',
  'Public Transport',
  'Agriculture',
  'Revenue and Land Administration',
  'Social Welfare',
  'Public Safety',
  'Corruption',
  'Local Administration',
  'Other',
]

// Maps exact category strings returned by the Python AI service
// (origin/feature/ai-engine: POST /api/ai/analyze) to frontend sector names.
export const AI_CATEGORY_TO_SECTOR = {
  'Water Supply': 'Water Supply',
  'Roads and Infrastructure': 'Roads and Infrastructure',
  Electricity: 'Electricity',
  Sanitation: 'Sanitation and Waste Management',
  'Public Health': 'Healthcare',
  'Public Safety': 'Public Safety',
}

export const GRIEVANCE_STATUSES = [
  'Submitted',
  'Pending',
  'In Progress',
  'Resolved',
]

// Clearly labelled prototype sample data for UI preview only.
// No data is loaded from or saved to a backend service yet.
export const SAMPLE_GRIEVANCES = [
  {
    id: 'JM-2026-1001',
    title: 'Overflowing garbage bin near central bus stop',
    category: 'Sanitation and Waste Management',
    status: 'In Progress',
    submittedDate: '2026-12-18',
    state: 'Telangana',
    district: 'Hyderabad',
    city: 'Hyderabad',
    address: 'Platform 2 exit, Central Bus Stop Road, Ward 14',
    description:
      'Garbage has been accumulating beside the bus stop shelter for several days, creating foul odour and blocking the pedestrian walkway.',
    updates: [
      {
        date: '2026-12-18',
        status: 'Submitted',
        note: 'Sample grievance logged in prototype view.',
      },
      {
        date: '2026-12-19',
        status: 'Pending',
        note: 'Awaiting local sanitation team schedule confirmation.',
      },
      {
        date: '2026-12-20',
        status: 'In Progress',
        note: 'Sample update: cleanup vehicle assigned for morning clearance.',
      },
    ],
  },
  {
    id: 'JM-2026-1002',
    title: 'Water pipeline leakage on Main Market Lane',
    category: 'Water Supply',
    status: 'Pending',
    submittedDate: '2026-12-20',
    state: 'Telangana',
    district: 'Rangareddy',
    city: 'Secunderabad',
    address: 'Opposite Cooperative Bank, Main Market Lane, Block B',
    description:
      'Continuous clean water leakage from a roadside joint is reducing pressure for nearby homes and pooling across the street.',
    updates: [
      {
        date: '2026-12-20',
        status: 'Submitted',
        note: 'Sample grievance logged in prototype view.',
      },
      {
        date: '2026-12-21',
        status: 'Pending',
        note: 'Sample update: queued for site inspection.',
      },
    ],
  },
  {
    id: 'JM-2026-1003',
    title: 'Streetlights not working along Park Avenue',
    category: 'Electricity',
    status: 'Resolved',
    submittedDate: '2026-12-10',
    state: 'Maharashtra',
    district: 'Pune',
    city: 'Pune',
    address: 'Stretch between Gate 1 and Gate 3, Park Avenue',
    description:
      'Four consecutive streetlight poles have been non-functional after dusk, making the footpath poorly lit for evening commuters.',
    updates: [
      {
        date: '2026-12-10',
        status: 'Submitted',
        note: 'Sample grievance logged in prototype view.',
      },
      {
        date: '2026-12-11',
        status: 'Pending',
        note: 'Queued for electrical maintenance team.',
      },
      {
        date: '2026-12-12',
        status: 'In Progress',
        note: 'Faulty feeder cable inspected and replaced.',
      },
      {
        date: '2026-12-14',
        status: 'Resolved',
        note: 'Sample update: lighting restored across all four poles.',
      },
    ],
  },
  {
    id: 'JM-2026-1004',
    title: 'Deep pothole near Government School turn',
    category: 'Roads and Infrastructure',
    status: 'Submitted',
    submittedDate: '2026-12-21',
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    city: 'Bengaluru',
    address: 'Near West Gate turn, School Cross Road, Sector 3',
    description:
      'A wide pothole at the corner turning causes two-wheelers to swerve during peak school hours.',
    updates: [
      {
        date: '2026-12-21',
        status: 'Submitted',
        note: 'Sample grievance logged in prototype view.',
      },
    ],
  },
  {
    id: 'JM-2026-1005',
    title: 'Blocked roadside drain causing water stagnation',
    category: 'Sanitation and Waste Management',
    status: 'In Progress',
    submittedDate: '2026-12-16',
    state: 'Uttar Pradesh',
    district: 'Lucknow',
    city: 'Lucknow',
    address: 'Corner of Station Approach Road, Zone 4',
    description:
      'Plastic debris has blocked the stormwater drain grating, leaving stagnant water near the bus bay entrance.',
    updates: [
      {
        date: '2026-12-16',
        status: 'Submitted',
        note: 'Sample grievance logged in prototype view.',
      },
      {
        date: '2026-12-17',
        status: 'Pending',
        note: 'Drainage inspection scheduled.',
      },
      {
        date: '2026-12-19',
        status: 'In Progress',
        note: 'Sample update: desilting team clearing the blocked grate.',
      },
    ],
  },
  {
    id: 'JM-2026-1006',
    title: 'Uncovered manhole beside pedestrian crossing',
    category: 'Public Safety',
    status: 'Pending',
    submittedDate: '2026-12-19',
    state: 'Tamil Nadu',
    district: 'Chennai',
    city: 'Chennai',
    address: 'East signal crossing, Lake View Main Road',
    description:
      'The protective lid on a footpath manhole is displaced, creating a serious fall hazard especially after dark.',
    updates: [
      {
        date: '2026-12-19',
        status: 'Submitted',
        note: 'Sample grievance logged in prototype view.',
      },
      {
        date: '2026-12-20',
        status: 'Pending',
        note: 'Sample update: temporary warning barricade requested.',
      },
    ],
  },
]

export const SAMPLE_PROFILE_NOTICE = {
  accountType: 'Citizen (Prototype Preview)',
  displayName: 'Not signed in — preview mode',
  note: 'Profile details (name, email, and phone number) will load here once backend authentication is connected.',
}
