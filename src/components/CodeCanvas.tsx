import React, { useState } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';

const syntaxTheme: Record<string, React.CSSProperties> = {
  'code[class*="language-"]': { color: 'var(--color-text-primary)', fontFamily: 'var(--font-mono)' },
  'pre[class*="language-"]': { color: 'var(--color-text-primary)', background: 'var(--color-bg-secondary)', textShadow: 'none' },
  comment: { color: 'var(--color-code-comment)' },
  prolog: { color: 'var(--color-code-comment)' },
  doctype: { color: 'var(--color-code-comment)' },
  punctuation: { color: 'var(--color-text-secondary)' },
  keyword: { color: 'var(--color-code-keyword)' },
  boolean: { color: 'var(--color-code-number)' },
  number: { color: 'var(--color-code-number)' },
  string: { color: 'var(--color-code-string)' },
  char: { color: 'var(--color-code-string)' },
  regex: { color: 'var(--color-code-string)' },
  function: { color: 'var(--color-code-function)' },
  'class-name': { color: 'var(--color-code-function)' },
  tag: { color: 'var(--color-code-keyword)' },
  'attr-name': { color: 'var(--color-code-function)' },
  'attr-value': { color: 'var(--color-code-string)' },
  property: { color: 'var(--color-code-function)' },
  operator: { color: 'var(--color-text-primary)' },
};

interface CodeCanvasProps {
  code: string;
  language: string;
  filename?: string;
}

const CodeCanvas: React.FC<CodeCanvasProps> = ({ code, language, filename }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy code:', err);
    }
  };

  // Get language display name
  const getLanguageName = (lang: string): string => {
    const langMap: Record<string, string> = {
      'javascript': 'JavaScript',
      'typescript': 'TypeScript',
      'python': 'Python',
      'java': 'Java',
      'cpp': 'C++',
      'c': 'C',
      'csharp': 'C#',
      'html': 'HTML',
      'css': 'CSS',
      'json': 'JSON',
      'sql': 'SQL',
      'bash': 'Bash',
      'shell': 'Shell',
      'jsx': 'JSX',
      'tsx': 'TSX'
    };
    return langMap[lang.toLowerCase()] || lang.charAt(0).toUpperCase() + lang.slice(1);
  };

  return (
    <div 
      style={{
        borderRadius: '14px',
        overflow: 'hidden',
        border: '1px solid var(--color-border-medium)',
        background: 'var(--color-bg-elevated)',
        marginTop: '1rem',
        marginBottom: '1rem',
        maxWidth: '100%',
        width: '100%'
      }}
    >
      {/* Header */}
      <div 
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0.75rem 1rem',
          background: 'var(--color-bg-secondary)',
          borderBottom: '1px solid var(--color-border-medium)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span 
            style={{
              fontSize: '0.875rem',
              fontWeight: 500,
              color: 'var(--color-text-primary)'
            }}
          >
            {filename || getLanguageName(language)}
          </span>
        </div>
        
        <button
          onClick={handleCopy}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.375rem',
            padding: '0.375rem 0.75rem',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            background: copied ? 'var(--color-success-soft)' : 'transparent',
            color: copied ? 'var(--color-success)' : 'var(--color-text-secondary)',
            fontSize: '0.8125rem',
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'all var(--transition-fast)'
          }}
          onMouseEnter={(e) => {
            if (!copied) {
              e.currentTarget.style.background = 'var(--color-accent-primary-soft)';
              e.currentTarget.style.color = 'var(--color-accent-primary)';
            }
          }}
          onMouseLeave={(e) => {
            if (!copied) {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = 'var(--color-text-secondary)';
            }
          }}
        >
          {copied ? (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              Copy code
            </>
          )}
        </button>
      </div>

      {/* Code Content */}
      <div 
        tabIndex={0}
        aria-label="Code example"
        style={{
          maxHeight: '500px',
          overflowY: 'auto',
          overflowX: 'auto'
        }}
      >
        <SyntaxHighlighter
          language={language}
          style={syntaxTheme}
          lineNumberStyle={{ color: 'var(--color-code-comment)' }}
          codeTagProps={{ style: { fontFamily: 'var(--font-mono)' } }}
          customStyle={{
            margin: 0,
            padding: '1.25rem',
            background: 'var(--color-bg-secondary)',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.875rem',
            lineHeight: '1.6',
            borderRadius: 0
          }}
          showLineNumbers={true}
          wrapLines={true}
        >
          {code}
        </SyntaxHighlighter>
      </div>
    </div>
  );
};

export default CodeCanvas;
