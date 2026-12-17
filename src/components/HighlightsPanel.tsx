import { useState } from 'react';
import { 
  Highlighter, 
  Trash2, 
  Filter, 
  Search, 
  BookOpen,
  ChevronDown,
  ChevronRight,
  X,
  Sparkles
} from 'lucide-react';
import { useHighlights } from '../hooks/useHighlights';
import { annotationColors as COLOR_VALUES } from '../styles/annotationColors';

interface HighlightsPanelProps {
  documentId: string;
  documentTitle: string;
  onClose: () => void;
  onAskAboutHighlight: (highlightContent: string) => void;
  onJumpToPage?: (pageNumber: number) => void;
}

const COLOR_LABELS: Record<string, string> = {
  yellow: 'Yellow',
  green: 'Green', 
  red: 'Red',
  blue: 'Blue',
  orange: 'Orange',
  pink: 'Pink',
  purple: 'Purple',
};

type Highlight = {
  _id: string;
  content: string;
  color: string;
  pageNumber?: number;
};

const HighlightsPanel: React.FC<HighlightsPanelProps> = ({
  documentId,
  documentTitle,
  onClose,
  onAskAboutHighlight,
  onJumpToPage,
}) => {
  const { summary, deleteHighlight } = useHighlights(documentId);
  const loading = summary === undefined;
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedColors, setCollapsedColors] = useState<Set<string>>(new Set());

  const handleDelete = async (highlightId: string) => {
    if (confirm('Delete this highlight?')) {
      setDeleteFailed(false);
      try {
        await deleteHighlight({ highlightId });
      } catch {
        setDeleteFailed(true);
      }
    }
  };

  const toggleColor = (color: string) => {
    setCollapsedColors(prev => {
      const next = new Set(prev);
      if (next.has(color)) {
        next.delete(color);
      } else {
        next.add(color);
      }
      return next;
    });
  };

  const filteredHighlights = summary?.byColor 
    ? Object.entries(summary.byColor as Record<string, Highlight[]>).reduce((acc, [color, highlights]) => {
        const filtered = (highlights || []).filter(h => 
          h.content.toLowerCase().includes(searchQuery.toLowerCase())
        );
        if (filtered.length > 0) {
          acc[color] = filtered;
        }
        return acc;
      }, {} as Record<string, Highlight[]>)
    : null;

  const totalHighlights = summary?.total || 0;

  return (
    <div 
      className="workspace-highlights flex flex-col h-full"
      style={{
        background: 'var(--color-bg-primary)',
      }}
    >
      {/* Header */}
      <div 
        className="flex items-center justify-between px-4 py-3 border-b"
        style={{
          borderColor: 'var(--color-border-light)',
          background: 'var(--color-bg-elevated)',
        }}
      >
        <div className="flex items-center gap-2">
          <BookOpen className="w-5 h-5" style={{ color: 'var(--color-action)' }} />
          <div>
            <h3 className="font-semibold text-sm" style={{ color: 'var(--color-text-primary)' }}>
              Highlights
            </h3>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              {totalHighlights} from {documentTitle}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label="Close highlights"
          className="p-1.5 rounded-lg hover:bg-hover transition-colors"
        >
          <X className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} />
        </button>
      </div>

      {deleteFailed && <p role="alert" className="p-3 text-error">Could not remove the highlight. Try again.</p>}

      {/* Search */}
      <div className="px-4 py-2 border-b" style={{ borderColor: 'var(--color-border-light)' }}>
        <div 
          className="flex items-center gap-2 px-3 py-2 rounded-lg"
          style={{ 
            background: 'var(--color-surface-soft)',
            border: '1px solid var(--color-border-medium)'
          }}
        >
          <Search className="w-4 h-4" style={{ color: 'var(--color-text-muted)' }} />
          <input
            type="text"
            placeholder="Search highlights..."
            aria-label="Search highlights"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="flex-1 bg-transparent text-sm"
            style={{ color: 'var(--color-text-primary)' }}
          />
        </div>
      </div>

      {/* Color Filter */}
      {summary?.byColor && Object.keys(summary.byColor).length > 1 && (
        <div className="px-4 py-2 border-b flex gap-2 overflow-x-auto" style={{ borderColor: 'var(--color-border-light)' }}>
          <button
            onClick={() => setSelectedColor(null)}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              !selectedColor ? 'ring-2 ring-offset-1' : ''
            }`}
            style={{
              background: !selectedColor ? 'var(--color-bg-secondary)' : 'var(--color-surface-soft)',
              color: 'var(--color-text-primary)',
              outlineColor: 'var(--color-focus)',
            }}
          >
            All ({totalHighlights})
          </button>
          {Object.entries(summary.byColor as Record<string, Highlight[]>).map(([color, highlights]) => (
            <button
              key={color}
              onClick={() => setSelectedColor(selectedColor === color ? null : color)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5 ${
                selectedColor === color ? 'ring-2 ring-offset-1' : ''
              }`}
              style={{
                background: 'var(--color-accent-primary-soft)',
                color: 'var(--color-text-primary)',
                outlineColor: 'var(--color-focus)',
              }}
            >
              <span 
                className="w-2 h-2 rounded-full" 
                style={{ background: COLOR_VALUES[color] || (/^#[0-9a-f]{6}$/i.test(color) ? color : COLOR_VALUES.yellow) }}
              />
              {COLOR_LABELS[color] || color} ({highlights.length})
            </button>
          ))}
        </div>
      )}

      {/* Highlights List */}
      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-6 w-6 border-2 border-accent border-t-transparent" />
          </div>
        ) : !filteredHighlights || Object.keys(filteredHighlights).length === 0 ? (
          <div className="text-center py-8">
            <Highlighter className="w-12 h-12 mx-auto mb-3 opacity-30" style={{ color: 'var(--color-text-muted)' }} />
            <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              {searchQuery ? 'No highlights match your search' : 'No highlights yet'}
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
              Select text in the document to highlight
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {Object.entries(filteredHighlights as Record<string, Highlight[]>)
              .filter(([color]) => !selectedColor || selectedColor === color)
              .map(([color, highlights]) => (
                <div key={color}>
                  {/* Color Header */}
                  <button
                    onClick={() => toggleColor(color)}
                    aria-expanded={!collapsedColors.has(color)}
                    className="flex items-center gap-2 w-full py-1.5 px-2 rounded-lg hover:bg-hover transition-colors"
                  >
                    {!collapsedColors.has(color) ? (
                      <ChevronDown className="w-4 h-4" style={{ color: 'var(--color-text-muted)' }} />
                    ) : (
                      <ChevronRight className="w-4 h-4" style={{ color: 'var(--color-text-muted)' }} />
                    )}
                    <span 
                      className="w-3 h-3 rounded-sm"
                      style={{ background: COLOR_VALUES[color] || (/^#[0-9a-f]{6}$/i.test(color) ? color : COLOR_VALUES.yellow) }}
                    />
                    <span className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>
                      {COLOR_LABELS[color] || color}
                    </span>
                    <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                      ({highlights.length})
                    </span>
                  </button>

                  {/* Highlights */}
                  {!collapsedColors.has(color) && (
                    <div className="ml-4 space-y-2 mt-1">
                      {highlights.map((highlight: Highlight) => (
                        <div
                          key={highlight._id}
                          className="p-3 rounded-lg border group"
                          style={{
                            background: 'var(--color-bg-tertiary)',
                            borderColor: 'var(--color-border-light)',
                          }}
                        >
                          <p className="text-base leading-relaxed" style={{ color: 'var(--color-text-primary)' }}>
                            {highlight.content}
                          </p>
                          <div className="flex items-center justify-between mt-2">
                            <div className="flex items-center gap-2">
                              {highlight.pageNumber && (
                                <span 
                                  className="text-xs px-2 py-0.5 rounded"
                                  style={{ 
                                    background: 'var(--color-surface-soft)',
                                    color: 'var(--color-text-secondary)' 
                                  }}
                                >
                                  Page {highlight.pageNumber}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => onAskAboutHighlight(highlight.content)}
                                className="p-1.5 rounded-lg hover:bg-hover transition-colors"
                                title="Ask about this"
                              >
                                <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--color-action)' }} />
                              </button>
                              <button
                                onClick={() => handleDelete(highlight._id)}
                                className="p-1.5 rounded-lg hover:bg-error-soft  transition-colors"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-error" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <div 
        className="px-4 py-3 border-t"
        style={{ borderColor: 'var(--color-border-light)' }}
      >
        <button
          onClick={() => onAskAboutHighlight('all my highlights')}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg font-medium text-sm transition-transform hover:scale-[1.02]"
          style={{
            background: 'var(--color-action)',
            color: 'var(--color-on-action)',
          }}
        >
          <Sparkles className="w-4 h-4" />
          Ask AI about my highlights
        </button>
      </div>
    </div>
  );
};

export default HighlightsPanel;
