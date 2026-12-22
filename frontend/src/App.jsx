import './App.css'

function App() {
  return (
    <div className="app-shell">
      <header className="navbar">
        <div className="nav-brand">
          <span className="brand-mark" aria-hidden="true">JM</span>
          <span className="brand-name">JanMitra</span>
        </div>
        <nav className="nav-links" aria-label="Primary Navigation">
          <a href="#welcome">Home</a>
          <a href="#how-it-works">How It Works</a>
          <a href="#status">Track Grievance</a>
          <a href="#submit" className="nav-cta">Submit Grievance</a>
        </nav>
      </header>

      <main>
        <section id="welcome" className="hero">
          <span className="badge">AI-Assisted Citizen Grievance Classification &amp; Routing</span>
          <h1>Faster, Transparent Public Grievance Resolution</h1>
          <p className="hero-subtitle">
            JanMitra helps citizens submit grievances in plain language while automatically
            classifying urgency, identifying the right department, and routing cases for
            timely action.
          </p>
          <div className="hero-actions">
            <a href="#submit" className="btn btn-primary">File a Grievance</a>
            <a href="#status" className="btn btn-secondary">Check Case Status</a>
          </div>
        </section>

        <section id="how-it-works" className="highlights">
          <div className="card">
            <h2>1. Submit</h2>
            <p>Citizens report civic issues through a simple, accessible interface.</p>
          </div>
          <div className="card">
            <h2>2. Classify</h2>
            <p>Our AI service categorizes the complaint and assesses priority automatically.</p>
          </div>
          <div className="card">
            <h2>3. Route</h2>
            <p>Cases are dispatched to the responsible department with full tracking.</p>
          </div>
        </section>
      </main>

      <footer className="footer">
        <p>JanMitra &middot; Hackathon Project Skeleton</p>
      </footer>
    </div>
  )
}

export default App
