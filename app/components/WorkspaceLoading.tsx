export default function WorkspaceLoading() {
  return <main className="interior-page" aria-busy="true" aria-label="Loading workspace">
    <div className="interior-shell" style={{ display: "grid", gap: 16 }}>
      <div style={{ height: 28, width: "42%", borderRadius: 8, background: "#dce7e1" }} />
      <div style={{ height: 14, width: "65%", borderRadius: 8, background: "#e4eae6" }} />
      <div className="interior-panel" style={{ minHeight: 130 }} />
      <div className="dashboard-grid">{[0, 1, 2].map(item => <div key={item} className="dashboard-card" aria-hidden="true" />)}</div>
    </div>
  </main>;
}
