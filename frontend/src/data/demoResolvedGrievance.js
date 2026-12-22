const BEFORE_SAMPLE_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="#e5e7eb"/>
    <rect y="120" width="640" height="240" fill="#4b5563"/>
    <ellipse cx="200" cy="240" rx="75" ry="28" fill="#1f2937"/>
    <ellipse cx="200" cy="243" rx="58" ry="18" fill="#60a5fa" opacity="0.65"/>
    <ellipse cx="430" cy="270" rx="90" ry="32" fill="#1f2937"/>
    <ellipse cx="430" cy="274" rx="68" ry="20" fill="#60a5fa" opacity="0.65"/>
    <rect x="16" y="16" width="330" height="34" rx="6" fill="#991b1b"/>
    <text x="30" y="38" fill="#ffffff" font-family="Arial, sans-serif" font-size="14" font-weight="bold">SAMPLE DEMO PHOTO - BEFORE (Potholes)</text>
  </svg>`
)}`

const AFTER_SAMPLE_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="#dcfce7"/>
    <rect y="120" width="640" height="240" fill="#374151"/>
    <rect x="40" y="232" width="120" height="10" rx="4" fill="#facc15"/>
    <rect x="260" y="232" width="120" height="10" rx="4" fill="#facc15"/>
    <rect x="480" y="232" width="120" height="10" rx="4" fill="#facc15"/>
    <rect x="16" y="16" width="330" height="34" rx="6" fill="#166534"/>
    <text x="30" y="38" fill="#ffffff" font-family="Arial, sans-serif" font-size="14" font-weight="bold">SAMPLE DEMO PHOTO - AFTER (Repaired)</text>
  </svg>`
)}`

export const DEMO_RESOLVED_GRIEVANCE = {
  id: 'JM-2026-01A58F95',
  dbId: 'JM-2026-01A58F95',
  isDemoSample: true,
  title: 'Damaged road with multiple potholes.',
  category: 'Roads and Infrastructure',
  status: 'Resolved',
  rawStatus: 'resolved',
  submittedDate: '2026-12-10',
  description: 'The road has multiple potholes, making vehicle movement difficult.',
  beforeProblem: 'Damaged road surface and water accumulation.',
  beforePhotoUrl: BEFORE_SAMPLE_SVG,
  state: 'Andhra Pradesh',
  district: 'Guntur',
  city: 'Guntur',
  address: 'Main Market Link Road, Ward 12 (Demonstration Sample)',
  resolution: {
    actionTaken: 'Potholes filled and damaged road surface repaired.',
    description: 'The road repair work has been completed.',
    afterPhotoUrl: AFTER_SAMPLE_SVG,
    resolvedDate: '2026-12-18',
    department: 'Roads and Infrastructure',
    verificationStatus: 'Demonstration Sample',
  },
  updates: [
    {
      date: '2026-12-10',
      status: 'Submitted',
      note: 'Grievance submitted by citizen (Demonstration sample).',
    },
    {
      date: '2026-12-11',
      status: 'Under Review',
      note: 'Classified under Roads and Infrastructure.',
    },
    {
      date: '2026-12-12',
      status: 'Assigned',
      note: 'Assigned to Roads and Infrastructure engineering team.',
    },
    {
      date: '2026-12-15',
      status: 'In Progress',
      note: 'Patching and resurfacing work started.',
    },
    {
      date: '2026-12-18',
      status: 'Resolved',
      note: 'Potholes filled and damaged road surface repaired.',
    },
  ],
}
