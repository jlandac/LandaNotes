import React, { useEffect, useRef, useState } from 'react';
import { GitFork, RefreshCw, Search } from 'lucide-react';
import { api, type GraphNode, type KnowledgeGraph } from '../../api/client';

interface GraphViewProps {
  dark: boolean;
  onSelectNote: (path: string) => void;
}

interface SimNode extends GraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export const GraphView: React.FC<GraphViewProps> = ({ dark, onSelectNote }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [graph, setGraph] = useState<KnowledgeGraph>({ nodes: [], edges: [] });
  const [filter, setFilter] = useState('');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const simNodesRef = useRef<SimNode[]>([]);
  const draggingRef = useRef<SimNode | null>(null);

  const loadGraph = async () => {
    const data = await api.getGraph();
    setGraph(data);
  };

  useEffect(() => {
    void loadGraph();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      if (!rect) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const width = canvas.clientWidth || 800;
    const height = canvas.clientHeight || 600;

    // Initialize positions in a circle
    const nodes: SimNode[] = graph.nodes.map((n, i) => {
      const angle = (i / Math.max(1, graph.nodes.length)) * Math.PI * 2;
      const radius = Math.min(width, height) * 0.28;
      return {
        ...n,
        x: width / 2 + Math.cos(angle) * radius + (Math.random() - 0.5) * 30,
        y: height / 2 + Math.sin(angle) * radius + (Math.random() - 0.5) * 30,
        vx: 0,
        vy: 0,
      };
    });
    simNodesRef.current = nodes;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));

    let animId = 0;
    const queryLower = filter.trim().toLowerCase();

    const step = () => {
      const w = canvas.clientWidth || 800;
      const h = canvas.clientHeight || 600;

      // Force-directed physics
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        // Gentle gravity to center
        a.vx += (w / 2 - a.x) * 0.002;
        a.vy += (h / 2 - a.y) * 0.002;

        // Repulsion between nodes
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 25;
          const force = 1800 / distSq;
          const dist = Math.sqrt(distSq);
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }

      // Spring attraction along edges
      for (const edge of graph.edges) {
        const a = nodeMap.get(edge.source);
        const b = nodeMap.get(edge.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const targetDist = 135;
        const force = (dist - targetDist) * 0.015;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }

      for (const n of nodes) {
        if (draggingRef.current === n) continue;
        n.vx *= 0.86;
        n.vy *= 0.86;
        n.x = Math.max(40, Math.min(w - 40, n.x + n.vx));
        n.y = Math.max(40, Math.min(h - 40, n.y + n.vy));
      }

      // Render
      ctx.clearRect(0, 0, w, h);

      // Edges
      for (const edge of graph.edges) {
        const a = nodeMap.get(edge.source);
        const b = nodeMap.get(edge.target);
        if (!a || !b) continue;
        const highlighted = hoveredId === a.id || hoveredId === b.id;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = highlighted
          ? '#818cf8'
          : dark
            ? 'rgba(161, 161, 170, 0.25)'
            : 'rgba(113, 113, 122, 0.3)';
        ctx.lineWidth = highlighted ? 2 : 1.2;
        ctx.stroke();
      }

      // Nodes
      for (const n of nodes) {
        const radius = Math.min(18, 7 + n.linkCount * 2.2);
        const matches =
          !queryLower ||
          n.title.toLowerCase().includes(queryLower) ||
          n.tags.some((t) => t.toLowerCase().includes(queryLower));
        const isHovered = hoveredId === n.id;

        ctx.beginPath();
        ctx.arc(n.x, n.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = isHovered
          ? '#a5b4fc'
          : matches
            ? '#6366f1'
            : dark
              ? 'rgba(113, 113, 122, 0.3)'
              : 'rgba(161, 161, 170, 0.45)';
        ctx.fill();

        if (isHovered) {
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
        }

        ctx.font = `${isHovered ? '600 ' : ''}12px system-ui, sans-serif`;
        ctx.fillStyle = matches
          ? dark
            ? '#e4e4e7'
            : '#18181b'
          : 'rgba(113, 113, 122, 0.45)';
        ctx.textAlign = 'center';
        ctx.fillText(n.title, n.x, n.y + radius + 15);
      }

      animId = requestAnimationFrame(step);
    };

    animId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [graph, filter, hoveredId, dark]);

  const findNodeAt = (clientX: number, clientY: number): SimNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (const n of simNodesRef.current) {
      const r = Math.min(20, 10 + n.linkCount * 2.2);
      const dx = n.x - x;
      const dy = n.y - y;
      if (dx * dx + dy * dy <= r * r) return n;
    }
    return null;
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <header
        className={`h-12 px-5 border-b flex items-center justify-between gap-4 shrink-0 ${
          dark ? 'border-zinc-800 bg-zinc-950/70' : 'border-zinc-200 bg-white/80'
        }`}
      >
        <div className="flex items-center gap-2">
          <GitFork className="h-4 w-4 text-indigo-400" />
          <h2 className="font-semibold text-sm">Grafo de Conocimiento</h2>
          <span className="text-xs text-zinc-500">
            ({graph.nodes.length} notas · {graph.edges.length} conexiones)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Resaltar nodo o etiqueta..."
              className={`pl-8 pr-3 py-1 rounded-lg text-xs border focus:outline-none focus:border-indigo-500 ${
                dark
                  ? 'bg-zinc-900 border-zinc-800 text-zinc-200'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-800'
              }`}
            />
          </div>
          <button
            type="button"
            onClick={() => void loadGraph()}
            className="p-1.5 rounded-lg hover:bg-zinc-800/60 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title="Recargar grafo"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 relative overflow-hidden">
        <canvas
          ref={canvasRef}
          className="w-full h-full cursor-grab active:cursor-grabbing"
          onMouseMove={(e) => {
            if (draggingRef.current && canvasRef.current) {
              const rect = canvasRef.current.getBoundingClientRect();
              draggingRef.current.x = e.clientX - rect.left;
              draggingRef.current.y = e.clientY - rect.top;
              return;
            }
            const hit = findNodeAt(e.clientX, e.clientY);
            setHoveredId(hit?.id ?? null);
          }}
          onMouseDown={(e) => {
            const hit = findNodeAt(e.clientX, e.clientY);
            if (hit) draggingRef.current = hit;
          }}
          onMouseUp={() => {
            draggingRef.current = null;
          }}
          onDoubleClick={(e) => {
            const hit = findNodeAt(e.clientX, e.clientY);
            if (hit) onSelectNote(hit.id);
          }}
        />
        <div className="absolute bottom-4 left-4 text-[11px] text-zinc-500 bg-zinc-900/70 backdrop-blur px-3 py-1.5 rounded-lg border border-zinc-800">
          Arrastra nodos para reorganizar · Doble clic en una nota para abrirla · Usa <code className="text-indigo-400">[[Nombre]]</code> para crear conexiones
        </div>
      </div>
    </div>
  );
};
