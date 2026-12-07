import { useMemo, useState } from 'react'
import './App.css'

type DraftNode = { key: string; xMeters: number; yMeters: number }
type DraftEdge = { from: string; to: string; distanceMeters: number }
type MapNode = { id: string; xMeters: number; yMeters: number }
type MapEdge = { id: string; from: string; to: string; distanceMeters: number }
type NavigationMap = {
  id: string
  name: string
  nodes: MapNode[]
  edges: MapEdge[]
}
type FoundPath = {
  status: 'Found'
  path: {
    start: string
    destination: string
    nodeIds: string[]
    edgeIds: string[]
    totalDistanceMeters: number
  }
}
type PathResult = FoundPath | { status: 'Unreachable' }
type VisualNode = MapNode & { label: string }

const initialNodes: DraftNode[] = [
  { key: 'A', xMeters: 0, yMeters: 0 },
  { key: 'B', xMeters: 8, yMeters: 6 },
  { key: 'C', xMeters: 18, yMeters: 6 },
  { key: 'D', xMeters: 26, yMeters: 0 },
]
const initialEdges: DraftEdge[] = [
  { from: 'A', to: 'B', distanceMeters: 10 },
  { from: 'B', to: 'C', distanceMeters: 10 },
  { from: 'C', to: 'D', distanceMeters: 10 },
  { from: 'A', to: 'D', distanceMeters: 40 },
  { from: 'D', to: 'A', distanceMeters: 32 },
]

async function apiRequest<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  })
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as
      | { detail?: string; title?: string }
      | null
    throw new Error(problem?.detail ?? problem?.title ?? `HTTP ${response.status}`)
  }
  return response.json() as Promise<T>
}

function App() {
  const [name, setName] = useState('Seongsu Fulfillment Hub')
  const [nodes, setNodes] = useState(initialNodes)
  const [edges, setEdges] = useState(initialEdges)
  const [savedMap, setSavedMap] = useState<NavigationMap | null>(null)
  const [nodeLabels, setNodeLabels] = useState<Record<string, string>>({})
  const [start, setStart] = useState('')
  const [destination, setDestination] = useState('')
  const [pathResult, setPathResult] = useState<PathResult | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isFindingPath, setIsFindingPath] = useState(false)
  const [error, setError] = useState('')

  const invalidateSnapshot = () => {
    setSavedMap(null)
    setNodeLabels({})
    setStart('')
    setDestination('')
    setPathResult(null)
    setError('')
  }

  const visualNodes: VisualNode[] = useMemo(
    () =>
      savedMap
        ? savedMap.nodes.map((node) => ({
            ...node,
            label: nodeLabels[node.id] ?? node.id.slice(0, 4),
          }))
        : nodes.map((node) => ({
            id: node.key,
            label: node.key || '?',
            xMeters: node.xMeters,
            yMeters: node.yMeters,
          })),
    [nodeLabels, nodes, savedMap],
  )
  const visualEdges: MapEdge[] = savedMap
    ? savedMap.edges
    : edges.map((edge, index) => ({
        id: `draft-${index}`,
        from: edge.from,
        to: edge.to,
        distanceMeters: edge.distanceMeters,
      }))
  const highlightedEdges = new Set(
    pathResult?.status === 'Found' ? pathResult.path.edgeIds : [],
  )
  const edgeGroups = new Map<string, MapEdge[]>()
  for (const edge of visualEdges) {
    const pair = JSON.stringify([edge.from, edge.to].sort())
    const group = edgeGroups.get(pair) ?? []
    group.push(edge)
    edgeGroups.set(pair, group)
  }
  const nodePositions = useMemo(() => {
    const [width, height, padding] = [760, 480, 72]
    const xs = visualNodes.map((node) => node.xMeters)
    const ys = visualNodes.map((node) => node.yMeters)
    const [minX, maxX] = [Math.min(...xs, 0), Math.max(...xs, 1)]
    const [minY, maxY] = [Math.min(...ys, 0), Math.max(...ys, 1)]
    const [xRange, yRange] = [Math.max(maxX - minX, 1), Math.max(maxY - minY, 1)]
    return Object.fromEntries(
      visualNodes.map((node) => [
        node.id,
        {
          label: node.label,
          x: padding + ((node.xMeters - minX) / xRange) * (width - padding * 2),
          y: height - padding - ((node.yMeters - minY) / yRange) * (height - padding * 2),
        },
      ]),
    ) as Record<string, { label: string; x: number; y: number }>
  }, [visualNodes])

  const updateNode = (index: number, patch: Partial<DraftNode>) => {
    const previousKey = nodes[index].key
    setNodes((current) => current.map((node, i) => (i === index ? { ...node, ...patch } : node)))
    if (patch.key !== undefined && patch.key !== previousKey) {
      setEdges((current) => current.map((edge) => ({
        ...edge,
        from: edge.from === previousKey ? patch.key! : edge.from,
        to: edge.to === previousKey ? patch.key! : edge.to,
      })))
    }
    invalidateSnapshot()
  }
  const updateEdge = (index: number, patch: Partial<DraftEdge>) => {
    setEdges((current) => current.map((edge, i) => (i === index ? { ...edge, ...patch } : edge)))
    invalidateSnapshot()
  }
  const addNode = () => {
    const key = String.fromCharCode(65 + nodes.length)
    setNodes((current) => [...current, { key, xMeters: current.length * 6, yMeters: 0 }])
    invalidateSnapshot()
  }
  const removeNode = (index: number) => {
    const removedKey = nodes[index].key
    setNodes((current) => current.filter((_, i) => i !== index))
    setEdges((current) => current.filter((edge) => edge.from !== removedKey && edge.to !== removedKey))
    invalidateSnapshot()
  }
  const addEdge = () => {
    setEdges((current) => [...current, { from: nodes[0]?.key ?? '', to: nodes[1]?.key ?? '', distanceMeters: 1 }])
    invalidateSnapshot()
  }
  const removeEdge = (index: number) => {
    setEdges((current) => current.filter((_, i) => i !== index))
    invalidateSnapshot()
  }

  const saveMap = async () => {
    setIsSaving(true)
    setError('')
    setPathResult(null)
    try {
      const map = await apiRequest<NavigationMap>('/api/maps', {
        method: 'POST',
        body: JSON.stringify({ name, nodes, edges }),
      })
      setSavedMap(map)
      setNodeLabels(Object.fromEntries(map.nodes.map((node, index) => [node.id, nodes[index]?.key ?? '?'])))
      setStart(map.nodes[0]?.id ?? '')
      setDestination(map.nodes.at(-1)?.id ?? '')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Map 저장에 실패했습니다.')
    } finally {
      setIsSaving(false)
    }
  }
  const findPath = async () => {
    if (!savedMap || !start || !destination) return
    setIsFindingPath(true)
    setError('')
    try {
      setPathResult(await apiRequest<PathResult>(`/api/maps/${savedMap.id}/paths`, {
        method: 'POST',
        body: JSON.stringify({ start, destination }),
      }))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '경로 탐색에 실패했습니다.')
    } finally {
      setIsFindingPath(false)
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark" aria-hidden="true">FL</div>
        <div><p className="eyebrow">FleetLab / Map Studio</p><h1>Navigation Map</h1></div>
        <div className={`snapshot-pill ${savedMap ? 'is-saved' : ''}`}><span />{savedMap ? 'Snapshot saved' : 'Unsaved draft'}</div>
      </header>

      <section className="workspace">
        <aside className="editor-panel">
          <div className="panel-heading">
            <div><p className="step-label">01 · Map definition</p><h2>Graph 구성</h2></div>
            <span className="count-badge">{nodes.length} nodes</span>
          </div>
          <label className="field-label" htmlFor="map-name">Map name</label>
          <input id="map-name" className="text-input map-name-input" value={name} maxLength={100} onChange={(event) => { setName(event.target.value); invalidateSnapshot() }} />

          <div className="editor-section">
            <div className="section-title-row"><h3>Nodes</h3><button className="add-button" type="button" onClick={addNode}>+ Add node</button></div>
            <div className="table-header node-grid"><span>KEY</span><span>X (m)</span><span>Y (m)</span><span /></div>
            <div className="row-list">
              {nodes.map((node, index) => (
                <div className="input-row node-grid" key={index}>
                  <input aria-label={`Node ${index + 1} key`} value={node.key} onChange={(event) => updateNode(index, { key: event.target.value })} />
                  <input aria-label={`Node ${node.key} x coordinate`} type="number" value={node.xMeters} onChange={(event) => updateNode(index, { xMeters: Number(event.target.value) })} />
                  <input aria-label={`Node ${node.key} y coordinate`} type="number" value={node.yMeters} onChange={(event) => updateNode(index, { yMeters: Number(event.target.value) })} />
                  <button className="remove-button" type="button" aria-label={`Remove node ${node.key}`} disabled={nodes.length <= 2} onClick={() => removeNode(index)}>×</button>
                </div>
              ))}
            </div>
          </div>

          <div className="editor-section">
            <div className="section-title-row"><h3>Directed edges</h3><button className="add-button" type="button" onClick={addEdge}>+ Add edge</button></div>
            <div className="table-header edge-grid"><span>FROM</span><span>TO</span><span>DISTANCE</span><span /></div>
            <div className="row-list">
              {edges.map((edge, index) => (
                <div className="input-row edge-grid" key={index}>
                  <select aria-label={`Edge ${index + 1} from`} value={edge.from} onChange={(event) => updateEdge(index, { from: event.target.value })}>
                    {nodes.map((node) => <option key={node.key} value={node.key}>{node.key}</option>)}
                  </select>
                  <select aria-label={`Edge ${index + 1} to`} value={edge.to} onChange={(event) => updateEdge(index, { to: event.target.value })}>
                    {nodes.map((node) => <option key={node.key} value={node.key}>{node.key}</option>)}
                  </select>
                  <div className="unit-input"><input aria-label={`Edge ${index + 1} distance`} type="number" min="0" step="0.1" value={edge.distanceMeters} onChange={(event) => updateEdge(index, { distanceMeters: Number(event.target.value) })} /><span>m</span></div>
                  <button className="remove-button" type="button" aria-label={`Remove edge ${index + 1}`} disabled={edges.length <= 1} onClick={() => removeEdge(index)}>×</button>
                </div>
              ))}
            </div>
          </div>

          {error && <p className="error-message">{error}</p>}
          <button className="primary-button" type="button" disabled={isSaving} onClick={saveMap}>{isSaving ? 'Saving snapshot…' : 'Save immutable snapshot'}<span aria-hidden="true">→</span></button>
          <p className="helper-text">저장할 때마다 새로운 Map ID와 Node / Edge ID가 발급됩니다.</p>
        </aside>

        <section className="canvas-panel">
          <div className="canvas-heading">
            <div><p className="step-label">02 · Visualization</p><h2>{name || 'Untitled map'}</h2></div>
            <div className="legend"><span><i className="legend-line" />Directed edge</span><span><i className="legend-line path" />Selected path</span></div>
          </div>
          <p className="graph-help">Node 좌표는 화면 위치, Edge 거리(m)는 경로 계산에 사용됩니다.</p>
          <div className="map-canvas">
            <div className="grid-label">Y</div>
            <svg role="img" aria-label="Navigation map graph" viewBox="0 0 760 480">
              <defs>
                <pattern id="small-grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M 24 0 L 0 0 0 24" className="small-grid-line" /></pattern>
                <pattern id="grid" width="120" height="120" patternUnits="userSpaceOnUse"><rect width="120" height="120" fill="url(#small-grid)" /><path d="M 120 0 L 0 0 0 120" className="grid-line" /></pattern>
                <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker>
                <marker id="path-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker>
              </defs>
              <rect width="760" height="480" fill="url(#grid)" />
              {Array.from(edgeGroups.values()).flatMap((group) => group.map((edge, index) => {
                const from = nodePositions[edge.from]
                const to = nodePositions[edge.to]
                if (!from || !to) return null
                const dx = to.x - from.x
                const dy = to.y - from.y
                const length = Math.hypot(dx, dy)
                if (length === 0) return null

                // A shared direction keeps reverse edges in the same lane ordering.
                const direction = edge.from < edge.to ? 1 : -1
                const offset = (index - (group.length - 1) / 2) * 64 * direction
                const controlX = (from.x + to.x) / 2 - (dy / length) * offset
                const controlY = (from.y + to.y) / 2 + (dx / length) * offset
                const startAngle = Math.atan2(controlY - from.y, controlX - from.x)
                const endAngle = Math.atan2(controlY - to.y, controlX - to.x)
                const inset = Math.min(30, length / 3)
                const x1 = from.x + Math.cos(startAngle) * inset
                const y1 = from.y + Math.sin(startAngle) * inset
                const x2 = to.x + Math.cos(endAngle) * inset
                const y2 = to.y + Math.sin(endAngle) * inset
                const labelX = (x1 + 2 * controlX + x2) / 4
                const labelY = (y1 + 2 * controlY + y2) / 4
                const label = `${edge.distanceMeters} m`
                const labelWidth = Math.max(38, label.length * 7 + 10)
                const isHighlighted = highlightedEdges.has(edge.id)
                return (
                  <g className={isHighlighted ? 'edge is-path' : 'edge'} key={edge.id}>
                    <title>{`${from.label} → ${to.label} · ${label}`}</title>
                    <path
                      d={`M ${x1} ${y1} Q ${controlX} ${controlY} ${x2} ${y2}`}
                      markerEnd={isHighlighted ? 'url(#path-arrow)' : 'url(#arrow)'}
                    />
                    <rect x={labelX - labelWidth / 2} y={labelY - 11} width={labelWidth} height="22" rx="11" />
                    <text x={labelX} y={labelY + 3} textAnchor="middle">{label}</text>
                  </g>
                )
              }))}
              {visualNodes.map((node) => {
                const position = nodePositions[node.id]
                if (!position) return null
                const isEndpoint = node.id === start || node.id === destination
                return (
                  <g className={`node ${isEndpoint ? 'is-endpoint' : ''}`} key={node.id} transform={`translate(${position.x} ${position.y})`}>
                    <circle r="27" /><text textAnchor="middle" y="6">{node.label}</text>
                    <text className="coordinate-label" textAnchor="middle" y="48">{node.xMeters}, {node.yMeters}</text>
                  </g>
                )
              })}
            </svg>
            <div className="x-axis-label">X</div>
          </div>

          <div className={`path-panel ${savedMap ? '' : 'is-disabled'}`}>
            <div className="path-panel-heading">
              <div><p className="step-label">03 · Path planning</p><h3>Shortest path</h3></div>
              {pathResult?.status === 'Found' && <strong className="distance-result">{pathResult.path.totalDistanceMeters} m</strong>}
              {pathResult?.status === 'Unreachable' && <strong className="unreachable-result">Unreachable</strong>}
            </div>
            <div className="path-controls">
              <label><span>START</span><select value={start} disabled={!savedMap} onChange={(event) => { setStart(event.target.value); setPathResult(null) }}>{savedMap?.nodes.map((node) => <option key={node.id} value={node.id}>Node {nodeLabels[node.id]}</option>)}</select></label>
              <span className="path-arrow" aria-hidden="true">→</span>
              <label><span>DESTINATION</span><select value={destination} disabled={!savedMap} onChange={(event) => { setDestination(event.target.value); setPathResult(null) }}>{savedMap?.nodes.map((node) => <option key={node.id} value={node.id}>Node {nodeLabels[node.id]}</option>)}</select></label>
              <button className="secondary-button" type="button" disabled={!savedMap || isFindingPath} onClick={findPath}>{isFindingPath ? 'Planning…' : 'Find path'}</button>
            </div>
            {!savedMap && <p className="path-placeholder">Map snapshot을 먼저 저장해 주세요.</p>}
            {savedMap && !pathResult && <p className="snapshot-id">Snapshot · {savedMap.id}</p>}
            {pathResult?.status === 'Found' && <p className="path-summary">{pathResult.path.nodeIds.map((id) => nodeLabels[id] ?? id.slice(0, 4)).join(' → ')}<span>{pathResult.path.edgeIds.length} edges</span></p>}
          </div>
        </section>
      </section>
    </main>
  )
}

export default App
