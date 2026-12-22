function BeforeAfterComparison({ grievance }) {
  if (!grievance || grievance.status !== 'Resolved') {
    return null
  }

  const resolution = grievance.resolution || {}
  const resolvedUpdate = [...(grievance.updates || [])]
    .reverse()
    .find((u) => u.status === 'Resolved')

  const beforePhoto = grievance.beforePhotoUrl || null
  const afterPhoto = resolution.afterPhotoUrl || null
  const beforeProblem = grievance.beforeProblem || grievance.category || 'Reported civic issue'
  const actionTaken =
    resolution.actionTaken || resolvedUpdate?.note || 'Corrective work completed by department'
  const resolutionDescription =
    resolution.description || resolvedUpdate?.note || 'Grievance marked as resolved.'
  const resolvedDate = resolution.resolvedDate || resolvedUpdate?.date || '—'
  const department = resolution.department || grievance.category || 'Assigned Department'

  return (
    <section
      className="dash-ba-section"
      aria-label="Grievance Resolution – Before & After"
    >
      <div className="dash-ba-header">
        <h3 className="dash-ba-heading">Grievance Resolution – Before &amp; After</h3>
        {grievance.isDemoSample && (
          <span className="dash-sample-pill">Demonstration Sample Data</span>
        )}
      </div>

      <div className="dash-ba-grid">
        <article className="dash-ba-card dash-ba-before">
          <div className="dash-ba-card-head">
            <span className="dash-ba-pill dash-ba-pill-before">BEFORE RESOLUTION</span>
          </div>

          <div className="dash-ba-photo-box">
            {beforePhoto ? (
              <img
                src={beforePhoto}
                alt={`Before resolution for ${grievance.title}`}
                className="dash-ba-photo"
              />
            ) : (
              <p className="dash-ba-no-photo">Before photograph not uploaded</p>
            )}
          </div>

          <dl className="dash-ba-meta">
            <div>
              <dt>Original Description</dt>
              <dd>{grievance.description}</dd>
            </div>
            <div>
              <dt>Problem Identified</dt>
              <dd>{beforeProblem}</dd>
            </div>
            <div>
              <dt>Original Submission Date</dt>
              <dd>{grievance.submittedDate}</dd>
            </div>
          </dl>
        </article>

        <article className="dash-ba-card dash-ba-after">
          <div className="dash-ba-card-head">
            <span className="dash-ba-pill dash-ba-pill-after">AFTER RESOLUTION</span>
          </div>

          <div className="dash-ba-photo-box">
            {afterPhoto ? (
              <img
                src={afterPhoto}
                alt={`After resolution for ${grievance.title}`}
                className="dash-ba-photo"
              />
            ) : (
              <p className="dash-ba-no-photo">After photograph not uploaded</p>
            )}
          </div>

          <dl className="dash-ba-meta">
            <div>
              <dt>Corrective Action Description</dt>
              <dd>{resolutionDescription}</dd>
            </div>
            <div>
              <dt>Work Completed</dt>
              <dd>{actionTaken}</dd>
            </div>
            <div>
              <dt>Resolution Date</dt>
              <dd>{resolvedDate}</dd>
            </div>
            <div>
              <dt>Department Responsible</dt>
              <dd>{department}</dd>
            </div>
          </dl>
        </article>
      </div>
    </section>
  )
}

export default BeforeAfterComparison
