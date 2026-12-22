import { useEffect, useState } from 'react'
import { requestCurrentPosition } from '../../utils/geolocation.js'
import {
  fetchNearestSachivalayams,
  fetchSachivalayamOfficers,
  searchSachivalayams,
} from '../../utils/sachivalayamApi.js'

function getLocationErrorMessage(err) {
  if (!err) return 'Unable to detect your location. Please use manual selection below.'
  switch (err.code) {
    case 'UNSUPPORTED':
      return 'Browser geolocation is not supported on this device. Please select or search your location manually.'
    case 1:
      return 'Location permission was denied. You can retry or search your Sachivalayam manually below.'
    case 2:
      return 'Location information is currently unavailable. Please retry or select your location manually.'
    case 3:
      return 'Location detection timed out. Please retry or search your location manually.'
    default:
      return 'Could not detect your location. Please search your location manually below.'
  }
}

function buildOsmEmbedUrl(lat, lng) {
  const delta = 0.012
  const left = (lng - delta).toFixed(5)
  const bottom = (lat - delta).toFixed(5)
  const right = (lng + delta).toFixed(5)
  const top = (lat + delta).toFixed(5)
  return `https://www.openstreetmap.org/export/embed.html?bbox=${left}%2C${bottom}%2C${right}%2C${top}&layer=mapnik&marker=${lat}%2C${lng}`
}

function buildDirectionsUrl(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`
}

function KnowYourSachivalayamSection() {
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [userCoords, setUserCoords] = useState(null)

  const [manualFilters, setManualFilters] = useState({
    state: 'Andhra Pradesh',
    district: '',
    mandal: '',
    villageOrWard: '',
    search: '',
  })
  const [filterOptions, setFilterOptions] = useState({
    states: [],
    districts: [],
    mandals: [],
    villages: [],
  })

  const [loadingOffices, setLoadingOffices] = useState(false)
  const [apiError, setApiError] = useState('')
  const [statusNotice, setStatusNotice] = useState('')
  const [nearbyOffices, setNearbyOffices] = useState([])
  const [selectedOffice, setSelectedOffice] = useState(null)
  const [officers, setOfficers] = useState([])
  const [loadingOfficers, setLoadingOfficers] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)

  useEffect(() => {
    let active = true
    searchSachivalayams().then((res) => {
      if (!active || !res.ok) return
      if (res.data?.filters) {
        setFilterOptions(res.data.filters)
      }
      if (Array.isArray(res.data?.sachivalayams) && res.data.sachivalayams.length > 0) {
        setNearbyOffices(res.data.sachivalayams)
      }
    })
    return () => {
      active = false
    }
  }, [])

  const loadOfficersForOffice = async (office) => {
    if (!office?.id) {
      setOfficers([])
      return
    }
    setLoadingOfficers(true)
    const res = await fetchSachivalayamOfficers(office.id)
    setLoadingOfficers(false)
    if (res.ok) {
      setOfficers(res.data?.officers || [])
    } else {
      setOfficers([])
    }
  }

  const selectOffice = (office) => {
    setSelectedOffice(office)
    loadOfficersForOffice(office)
  }

  const handleDetectLocation = async () => {
    if (locating) return
    setLocating(true)
    setLocationError('')
    setApiError('')
    setStatusNotice('')

    try {
      const position = await requestCurrentPosition()
      const coords = position?.coords || position
      if (
        typeof coords?.latitude !== 'number' ||
        typeof coords?.longitude !== 'number'
      ) {
        throw { code: 2 }
      }

      setUserCoords({ latitude: coords.latitude, longitude: coords.longitude })
      setLocating(false)
      setLoadingOffices(true)
      setHasSearched(true)

      const res = await fetchNearestSachivalayams({
        lat: coords.latitude,
        lng: coords.longitude,
        limit: 5,
      })

      setLoadingOffices(false)
      if (!res.ok) {
        setApiError(res.message || 'Failed to find nearest Sachivalayam.')
        setNearbyOffices([])
        setSelectedOffice(null)
        setOfficers([])
        return
      }

      const list = res.data?.nearby || []
      setNearbyOffices(list)
      if (res.data?.nearest) {
        selectOffice(res.data.nearest)
        setStatusNotice(
          `Nearest Sachivalayam found: ${res.data.nearest.name} (${res.data.nearest.distance_km} km away).`
        )
      } else {
        setSelectedOffice(null)
        setOfficers([])
      }
    } catch (err) {
      setLocationError(getLocationErrorMessage(err))
    } finally {
      setLocating(false)
      setLoadingOffices(false)
    }
  }

  const handleManualSearch = async (event) => {
    event.preventDefault()
    setLocationError('')
    setApiError('')
    setLoadingOffices(true)
    setHasSearched(true)

    const res = await searchSachivalayams(manualFilters)
    setLoadingOffices(false)

    if (!res.ok) {
      setApiError(res.message || 'Failed to search Sachivalayam records.')
      setNearbyOffices([])
      setSelectedOffice(null)
      setOfficers([])
      return
    }

    const list = res.data?.sachivalayams || []
    setNearbyOffices(list)
    if (list.length > 0) {
      selectOffice(list[0])
    } else {
      setSelectedOffice(null)
      setOfficers([])
    }
  }

  return (
    <div className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">Civic Directory</span>
        <h1 className="dash-page-title">Know Your Sachivalayam</h1>
        <p className="dash-page-subtitle">
          Find your nearest Grama/Ward Sachivalayam and know the officers serving your area.
        </p>
      </div>

      <div className="dash-panel">
        <div className="dash-sachivalayam-actions">
          <button
            type="button"
            className="btn btn-primary btn-action"
            onClick={handleDetectLocation}
            disabled={locating || loadingOffices}
          >
            {locating ? 'Detecting Location...' : 'Detect My Location'}
          </button>
          {userCoords && (
            <span className="dash-ai-meta">
              GPS detected: {userCoords.latitude.toFixed(4)}, {userCoords.longitude.toFixed(4)}
            </span>
          )}
        </div>

        {locationError && (
          <div className="dash-notice dash-notice-warn" role="alert">
            <span>{locationError}</span>{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={handleDetectLocation}
            >
              Retry
            </button>
          </div>
        )}

        {statusNotice && !apiError && (
          <div className="dash-notice dash-notice-confirm" role="status">
            {statusNotice}
          </div>
        )}

        <form className="dash-sachivalayam-search" onSubmit={handleManualSearch}>
          <div className="auth-form-row">
            <div className="auth-field">
              <label className="auth-label" htmlFor="sach-state">
                State
              </label>
              <input
                id="sach-state"
                type="text"
                className="auth-input"
                value={manualFilters.state}
                onChange={(e) =>
                  setManualFilters((prev) => ({ ...prev, state: e.target.value }))
                }
                placeholder="e.g., Andhra Pradesh"
              />
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="sach-district">
                District
              </label>
              <input
                id="sach-district"
                type="text"
                list="sach-district-list"
                className="auth-input"
                value={manualFilters.district}
                onChange={(e) =>
                  setManualFilters((prev) => ({ ...prev, district: e.target.value }))
                }
                placeholder="Enter district"
              />
              <datalist id="sach-district-list">
                {filterOptions.districts.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="sach-mandal">
                Mandal / Municipality
              </label>
              <input
                id="sach-mandal"
                type="text"
                list="sach-mandal-list"
                className="auth-input"
                value={manualFilters.mandal}
                onChange={(e) =>
                  setManualFilters((prev) => ({ ...prev, mandal: e.target.value }))
                }
                placeholder="Enter mandal"
              />
              <datalist id="sach-mandal-list">
                {filterOptions.mandals.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="sach-village">
                Village / Ward
              </label>
              <input
                id="sach-village"
                type="text"
                list="sach-village-list"
                className="auth-input"
                value={manualFilters.villageOrWard}
                onChange={(e) =>
                  setManualFilters((prev) => ({ ...prev, villageOrWard: e.target.value }))
                }
                placeholder="Enter village or ward"
              />
              <datalist id="sach-village-list">
                {(filterOptions.villages || []).map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="dash-track-row">
            <input
              id="sach-search"
              type="text"
              className="auth-input"
              value={manualFilters.search}
              onChange={(e) =>
                setManualFilters((prev) => ({ ...prev, search: e.target.value }))
              }
              placeholder="Search by Sachivalayam name, code, village, or ward"
            />
            <button
              type="submit"
              className="btn btn-secondary btn-action dash-track-btn"
              disabled={loadingOffices}
            >
              {loadingOffices ? 'Searching...' : 'Find Sachivalayam'}
            </button>
          </div>
        </form>

        {apiError && (
          <div className="dash-error-banner" role="alert">
            {apiError}
          </div>
        )}
      </div>

      {hasSearched && !loadingOffices && !selectedOffice && !apiError && (
        <div className="dash-panel dash-empty-state" role="status">
          <p>
            No verified Sachivalayam records matched your location yet. Once verified government
            Sachivalayam records are imported into the database, they will appear here.
          </p>
        </div>
      )}

      {selectedOffice && (
        <>
          <div className="dash-panel dash-sachivalayam-card">
            <div className="dash-track-result-header">
              <div>
                <span className="dash-sample-pill">
                  {selectedOffice.type} Sachivalayam &middot; {selectedOffice.sachivalayam_code}
                </span>
                <h2 className="dash-track-title">{selectedOffice.name}</h2>
                {typeof selectedOffice.distance_km === 'number' && (
                  <p className="dash-track-meta">
                    Distance: <strong>{selectedOffice.distance_km} km</strong> from your location
                  </p>
                )}
              </div>
              <a
                href={buildDirectionsUrl(selectedOffice.latitude, selectedOffice.longitude)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-action"
              >
                Get Directions
              </a>
            </div>

            <dl className="dash-detail-grid">
              <div className="dash-detail-item">
                <dt>State</dt>
                <dd>{selectedOffice.state}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>District</dt>
                <dd>{selectedOffice.district}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>Mandal</dt>
                <dd>{selectedOffice.mandal}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>Village / Ward</dt>
                <dd>{selectedOffice.village_or_ward}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>Complete Address</dt>
                <dd>{selectedOffice.address}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>Office Contact</dt>
                <dd>{selectedOffice.contact_number || 'Not publicly listed'}</dd>
              </div>
            </dl>

            <div className="dash-sachivalayam-map-wrap">
              <iframe
                title={`Map of ${selectedOffice.name}`}
                src={buildOsmEmbedUrl(selectedOffice.latitude, selectedOffice.longitude)}
                className="dash-sachivalayam-map"
                loading="lazy"
              />
            </div>

            {nearbyOffices.length > 1 && (
              <div className="dash-sachivalayam-nearby">
                <h3 className="dash-subheading">Other Nearby Sachivalayams</h3>
                <div className="dash-sample-ids">
                  {nearbyOffices.map((office) => (
                    <button
                      key={office.id}
                      type="button"
                      className={`dash-sample-id-chip${
                        office.id === selectedOffice.id ? ' dash-filter-pill-active' : ''
                      }`}
                      onClick={() => selectOffice(office)}
                    >
                      {office.name}
                      {typeof office.distance_km === 'number'
                        ? ` (${office.distance_km} km)`
                        : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="dash-panel">
            <h2 className="dash-panel-title">Assigned Officers</h2>
            <p className="dash-panel-subtitle">
              Officials serving at {selectedOffice.name}
            </p>

            {loadingOfficers ? (
              <p className="dash-ai-meta">Loading assigned officers...</p>
            ) : officers.length === 0 ? (
              <div className="dash-empty-state" role="status">
                <p>Officer information not yet available.</p>
              </div>
            ) : (
              <div className="dash-officer-grid">
                {officers.map((officer) => (
                  <article key={officer.id} className="dash-officer-card">
                    <h3 className="dash-officer-name">{officer.full_name}</h3>
                    <p className="dash-officer-designation">{officer.designation}</p>
                    <dl className="dash-officer-meta">
                      <div>
                        <dt>Department</dt>
                        <dd>{officer.department}</dd>
                      </div>
                      <div>
                        <dt>Official Contact</dt>
                        <dd>{officer.contact_number || 'Not publicly listed'}</dd>
                      </div>
                      {officer.office_contact && (
                        <div>
                          <dt>Office Contact</dt>
                          <dd>{officer.office_contact}</dd>
                        </div>
                      )}
                    </dl>
                  </article>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export default KnowYourSachivalayamSection
