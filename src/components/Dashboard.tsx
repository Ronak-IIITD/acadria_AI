import { useState, useEffect, useRef, useCallback } from 'react';
import '../styles/workspace.css';
import FileUpload from './FileUpload';
import { listDocumentsFromBackend, getDocumentContent, deleteDocumentFromBackend } from '../services/uploadService';
import FileList from './FileList';
import CalmChatWindow from './CalmChatWindow';
import type { StudyFile, AiModel, SourceReference } from '../types';
import ChatHeader from './ChatHeader';
import SidebarMenu from './SidebarMenu';
import PdfViewer from './PdfViewer';
import FlashcardGenerator from './FlashcardGenerator';
import FlashcardDeck from './FlashcardDeck';
import QuizGenerator from './QuizGenerator';
import QuizTaker from './QuizTaker';
import SummaryViewer from './SummaryViewer';
import KeyTakeawaysPanel from './KeyTakeawaysPanel';
import SplitView from './SplitView';
import { AiModel as AiModelEnum } from '../types';
import { Flashcard, Quiz, Summary } from '@/domain/studyTypes';
import { Columns2, Maximize2, Minimize2 } from 'lucide-react';
import { generateQuiz, generateSummary, generateKeyTakeaways } from '@/services/studyToolsService';
import StudyHub from './StudyHub';
import { saveSpaceSources, type StudySpace } from './StudySpaces';
import { useUser } from '@clerk/react';


const FLASHCARDS_STORAGE_KEY = 'studysync_flashcards';

type WorkspaceView='home' | 'study';

const Dashboard: React.FC = () => {
  const { user } = useUser();
  const [files, setFiles] = useState<StudyFile[]>([]);
  const [documentError, setDocumentError] = useState<{ message: string; retry?: boolean } | null>(null);
  const [documentLoadAttempt, setDocumentLoadAttempt] = useState(0);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const openingMaterialRef = useRef(false);
  const hasOpenedMaterialRef = useRef(false);

  useEffect(() => {
    let active = true;
    setIsLoadingDocuments(true);
    listDocumentsFromBackend().then(({ documents }) => {
      if (!active) return;
      const restored = documents.map(document => ({
        id: document.id, name: document.filename, size: document.size, content: '',
        type: document.filename.split('.').pop()!.toUpperCase() as StudyFile['type'],
        createdAt: document.created_at ?? undefined,
      }));
      setFiles(current => [...current, ...restored.filter(file => !current.some(existing => existing.id === file.id))]);
      // Retry leaves the user's current selection unchanged.
      if (documentLoadAttempt === 0 && !hasOpenedMaterialRef.current) {
        setSelectedFileIds(current => new Set([...current, ...restored.map(file => file.id)]));
      }
      setDocumentError(current => current?.retry ? null : current);
    }).catch(error => {
      if (active) setDocumentError({
        message: error instanceof Error ? error.message : 'Could not load your documents. Please try again.',
        retry: true,
      });
    }).finally(() => {
      if (active) setIsLoadingDocuments(false);
    });
    return () => { active = false; };
  }, [documentLoadAttempt]);
  const [selectedFileIds, setSelectedFileIds] = useState<Set<string>>(new Set()); // New: track selected files
  const [selectedModel, setSelectedModel] = useState<AiModel>(AiModelEnum.GEMINI_FLASH);
  const [viewingFile, setViewingFile] = useState<StudyFile | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string>('');
  const [citationTarget, setCitationTarget] = useState<{
    fileId: string;
    page: number;
    bbox?: [number, number, number, number];
    pageSize?: [number, number];
  } | null>(null);
  
  // Flashcard state
  const [flashcards, setFlashcards] = useState<Record<string, Flashcard[]>>({});
  const [generatingFor, setGeneratingFor] = useState<StudyFile | null>(null);
  const [studyingFile, setStudyingFile] = useState<StudyFile | null>(null);

  // Quiz state
  const [quizGeneratingFor, setQuizGeneratingFor] = useState<StudyFile | null>(null);
  const [currentQuiz, setCurrentQuiz] = useState<Quiz | null>(null);
  const [isQuizLoading, setIsQuizLoading] = useState(false);

  // Summary state
  const [summaryFile, setSummaryFile] = useState<StudyFile | null>(null);
  const [currentSummary, setCurrentSummary] = useState<Summary | null>(null);
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);

  // Key Takeaways state
  const [takeawaysFile, setTakeawaysFile] = useState<StudyFile | null>(null);
  const [currentTakeaways, setCurrentTakeaways] = useState<string[]>([]);
  const [isTakeawaysLoading, setIsTakeawaysLoading] = useState(false);

  // UI state
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [levelUpEnabled, setLevelUpEnabled] = useState(false);
  const [isSplitView, setIsSplitView] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('home');
  const [space, setSpace] = useState<StudySpace | null>(null);
  const [mobilePane, setMobilePane] = useState<'reader' | 'chat'>('reader');
  const [isOpeningMaterial, setIsOpeningMaterial] = useState(false);
  
  // Resizable panel state
  const [pdfWidth, setPdfWidth] = useState(50); // percentage when viewing file
  const [isResizingPdf, setIsResizingPdf] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Responsive: stack on small screens
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const update = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Load flashcards from localStorage on mount
  useEffect(() => {
    const stored = localStorage.getItem(FLASHCARDS_STORAGE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        // Convert date strings back to Date objects
        const converted: Record<string, Flashcard[]> = {};
        for (const [docId, cards] of Object.entries(parsed)) {
          converted[docId] = (cards as Flashcard[]).map(card => ({
            ...card,
            created: new Date(card.created),
            lastReviewed: card.lastReviewed ? new Date(card.lastReviewed) : undefined,
            nextReviewDate: new Date(card.nextReviewDate),
          }));
        }
        setFlashcards(converted);
      } catch (err) {
        console.error('Failed to load flashcards:', err);
      }
    }
  }, []);

  // Save flashcards to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem(FLASHCARDS_STORAGE_KEY, JSON.stringify(flashcards));
  }, [flashcards]);

  const handleFilesAdded = (newFiles: StudyFile[]) => {
    setFiles(prevFiles => [...prevFiles, ...newFiles]);
    // Auto-select newly added files
    setSelectedFileIds(prev => {
      const newSet = new Set(prev);
      newFiles.forEach(file => newSet.add(file.id));
      return newSet;
    });
  };

  const handleFileDelete = async (fileId: string) => {
    if (!await deleteDocumentFromBackend(fileId)) {
      setDocumentError({ message: 'Could not delete the document. Please try again.' });
      return;
    }
    setDocumentError(null);
    setViewingFile(current => current?.id === fileId ? null : current);
    setFiles(prevFiles => prevFiles.filter(f => f.id !== fileId));
    // Remove from selected files
    setSelectedFileIds(prev => {
      const newSet = new Set(prev);
      newSet.delete(fileId);
      return newSet;
    });
    // Also delete associated flashcards
    const updatedFlashcards = { ...flashcards };
    delete updatedFlashcards[fileId];
    setFlashcards(updatedFlashcards);
  };

  const handleFileView = async (file: StudyFile) => {
    const openingFromHome = workspaceView === 'home';

    if (openingMaterialRef.current) return;

    openingMaterialRef.current = true;
    setIsOpeningMaterial(true);

    try {
      const loaded = file.content
        ? file
        : { ...file, content: await getDocumentContent(file.id) };
      setFiles(current =>
        current.map(existing => (existing.id === loaded.id ? loaded : existing))
      );
      setViewingFile(loaded);
      setMobilePane('reader');
      setDocumentError(null);

      if (openingFromHome) {
        setSpace(null);
        hasOpenedMaterialRef.current = true;
        setSelectedFileIds(new Set([loaded.id]));
        setCitationTarget(null);
        setWorkspaceView('study');
      }
    } catch (error) {
      setDocumentError({
        message: error instanceof Error ? error.message : 'Could not open the document.',
      });
    } finally {
      openingMaterialRef.current = false;
      setIsOpeningMaterial(false);
    }
  };

  const handleSourceClick = async (source: SourceReference) => {
    if (!source.document_id) return;
    const file = files.find(existing => existing.id === source.document_id);
    if (!file) return;
    try {
      const loaded = file.content ? file : { ...file, content: await getDocumentContent(file.id) };
      setFiles(current => current.map(existing => existing.id === loaded.id ? loaded : existing));
      setCitationTarget({
        fileId: loaded.id,
        page: source.page_index !== undefined ? source.page_index + 1 : (source.page ?? 1),
        bbox: source.bbox,
        pageSize: source.page_size,
      });
      setViewingFile(loaded);
      setMobilePane('reader');
      setDocumentError(null);
    } catch (error) {
      setDocumentError({ message: error instanceof Error ? error.message : 'Could not open the cited source.' });
    }
  };

  const handleFileToggle = (fileId: string) => {
    setSelectedFileIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(fileId)) {
        newSet.delete(fileId);
      } else {
        newSet.add(fileId);
      }
      return newSet;
    });
  };

  const handleSelectAllFiles = () => {
    if (selectedFileIds.size === files.length) {
      // Deselect all
      setSelectedFileIds(new Set());
    } else {
      // Select all
      setSelectedFileIds(new Set(files.map(f => f.id)));
    }
  };

  // Get only selected files for AI chat
  const selectedFiles = files.filter(f => selectedFileIds.has(f.id));
  const sourcesChanged = space && (space.ids.length !== selectedFiles.length ||
    space.ids.some(id => !selectedFileIds.has(id)));

  const saveSources = () => {
    if (!user || !space || !selectedFiles.length) return;
    try {
      const updated = saveSpaceSources(user.id, space, selectedFiles.map(file => file.id));
      if (!updated) {
        setDocumentError({ message: 'This space has changed. Reopen it from Home before saving.' });
        return;
      }
      setSpace(updated);
      setDocumentError(null);
    } catch {
      setDocumentError({ message: 'Could not save sources. Check your browser storage.' });
    }
  };
  const viewerFocus = viewingFile && citationTarget?.fileId === viewingFile.id ? citationTarget : null;

  const handleAskAboutSelection = (question: string) => {
    setPendingQuestion(question);
    setMobilePane('chat');
  };

  const handleGenerateFlashcards = (file: StudyFile) => {
    setGeneratingFor(file);
  };

  const handleFlashcardsGenerated = (newCards: Flashcard[]) => {
    if (generatingFor) {
      const docId = generatingFor.id;
      setFlashcards(prev => ({
        ...prev,
        [docId]: [...(prev[docId] || []), ...newCards],
      }));
      setGeneratingFor(null);
      setStudyingFile(generatingFor); // Start studying immediately
    }
  };

  const handleStudyFlashcards = (file: StudyFile) => {
    setStudyingFile(file);
  };

  const handleUpdateFlashcard = (updatedCard: Flashcard) => {
    if (studyingFile) {
      const docId = studyingFile.id;
      setFlashcards(prev => ({
        ...prev,
        [docId]: prev[docId].map(card => 
          card.id === updatedCard.id ? updatedCard : card
        ),
      }));
    }
  };

  // Quiz handlers
  const handleGenerateQuiz = (file: StudyFile) => {
    setQuizGeneratingFor(file);
  };

  const handleQuizGenerate = async (count: number, difficulty: 'easy' | 'medium' | 'hard' | 'mixed') => {
    if (!quizGeneratingFor) return;
    
    setIsQuizLoading(true);
    try {
      const quiz = await generateQuiz(quizGeneratingFor.id, count, difficulty);
      setCurrentQuiz(quiz);
      setQuizGeneratingFor(null);
    } catch (error) {
      console.error('Failed to generate quiz:', error);
      alert('Failed to generate quiz. Please try again.');
      setQuizGeneratingFor(null);
    } finally {
      setIsQuizLoading(false);
    }
  };

  const handleQuizComplete = (score: number, totalQuestions: number) => {
    console.log(`Quiz completed: ${score}/${totalQuestions}`);
    // Could save quiz results here
  };

  // Summary handlers
  const handleGenerateSummary = (file: StudyFile) => {
    setSummaryFile(file);
    setCurrentSummary(null);
    handleSummaryGenerate('detailed', file); // Start with detailed summary
  };

  const handleSummaryGenerate = async (mode: 'brief' | 'detailed' | 'bullets', file = summaryFile) => {
    if (!file) return;
    
    setIsSummaryLoading(true);
    try {
      const summary = await generateSummary(file.id, mode);
      setCurrentSummary(summary);
    } catch (error) {
      console.error('Failed to generate summary:', error);
      alert('Failed to generate summary. Please try again.');
    } finally {
      setIsSummaryLoading(false);
    }
  };

  // Key Takeaways handlers
  const handleGenerateKeyTakeaways = (file: StudyFile) => {
    setTakeawaysFile(file);
    setCurrentTakeaways([]);
    handleTakeawaysGenerate(5, file);
  };

  const handleTakeawaysGenerate = async (count: number, file = takeawaysFile) => {
    if (!file) return;
    
    setIsTakeawaysLoading(true);
    try {
      const takeaways = await generateKeyTakeaways(file.id, count);
      setCurrentTakeaways(takeaways);
    } catch (error) {
      console.error('Failed to generate key takeaways:', error);
      alert('Failed to generate key takeaways. Please try again.');
    } finally {
      setIsTakeawaysLoading(false);
    }
  };

  // Panel resize handlers
  const handlePdfMouseDown = useCallback(() => {
    setIsResizingPdf(true);
  }, []);

  useEffect(() => {
    let rafId: number | null = null;
    
    const handleMouseMove = (e: MouseEvent) => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      
      rafId = requestAnimationFrame(() => {
        if (isResizingPdf && containerRef.current) {
          const containerRect = containerRef.current.getBoundingClientRect();
          const newPdfWidth = ((e.clientX - containerRect.left) / containerRect.width) * 100;
          if (newPdfWidth >= 30 && newPdfWidth <= 70) {
            setPdfWidth(newPdfWidth);
          }
        }
      });
    };

    const handleMouseUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      setIsResizingPdf(false);
    };

    if (isResizingPdf) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    }

    return () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isResizingPdf]);
  
  return (
    <div className="workspace content-container flex flex-col h-full" ref={containerRef}>
      {/* Chat Header */}
      {workspaceView === 'study' && <ChatHeader
        onMenuClick={() => setIsMenuOpen(true)}
        onHome={() => {
          setIsMenuOpen(false);
          setWorkspaceView('home');
        }}
        fileCount={selectedFiles.length}
      />}

      {/* Sidebar Menu Overlay */}
      <div hidden={workspaceView === 'home'} inert={workspaceView === 'home'}>
      <SidebarMenu
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        files={files}
        selectedFileIds={selectedFileIds}
        onToggleFile={handleFileToggle}
        onSelectAll={handleSelectAllFiles}
        onFileDelete={handleFileDelete}
        onFileView={(file) => {
          void handleFileView(file);
          setIsMenuOpen(false);
        }}
        onFilesAdded={handleFilesAdded}
        flashcardCounts={Object.fromEntries(
          Object.entries(flashcards).map(([docId, cards]) => [docId, cards.length])
        )}
        onGenerateFlashcards={handleGenerateFlashcards}
        onStudyFlashcards={handleStudyFlashcards}
        onGenerateQuiz={handleGenerateQuiz}
        onGenerateSummary={handleGenerateSummary}
        onGenerateTakeaways={handleGenerateKeyTakeaways}
      />
      </div>

      {documentError && (
        <div role="alert" className="workspace-alert bg-error-soft text-error px-4 py-2 text-sm">
          {documentError.message}
          {documentError.retry && (
            <button
              className="ml-3 underline disabled:opacity-50"
              disabled={isLoadingDocuments}
              onClick={() => setDocumentLoadAttempt(attempt => attempt + 1)}
            >
              {isLoadingDocuments ? 'Retrying…' : 'Retry'}
            </button>
          )}
          <button className="ml-3 underline" onClick={() => setDocumentError(null)}>Dismiss</button>
        </div>
      )}
      {(isSummaryLoading || isTakeawaysLoading) && (
        <div role="status" className="px-4 py-3 text-sm" style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}>
          {isSummaryLoading ? 'Preparing your summary…' : 'Finding the key takeaways…'}
        </div>
      )}
      {/* Main Content Area */}
        {workspaceView === 'home' ? (
          <div className="study-hub-shell flex-1 min-w-0 min-h-0">
              {isOpeningMaterial && (
                  <p role="status" className="study-hub-opening">
                      Opening material...
                  </p>
              )}

              <StudyHub
                  files={files}
                  isLoading={isLoadingDocuments}
                  onFilesAdded={handleFilesAdded}
                  onOpenMaterial={handleFileView}
                  onOpenSpace={next => {
                    if (openingMaterialRef.current) return;
                    hasOpenedMaterialRef.current = true;
                    setSpace(next);
                    setSelectedFileIds(new Set(files.filter(file => next.ids.includes(file.id)).map(file => file.id)));
                    setViewingFile(null);
                    setCitationTarget(null);
                    setDocumentError(null);
                    setWorkspaceView('study');
                  }}
              />
          </div>
      ) : (
        <>
        {(space || (isMobile && viewingFile)) && (
          <div className="study-context">
            {space && <>
              <strong className="truncate" title={space.name}>{space.name}</strong>
              {sourcesChanged && selectedFiles.length > 0 &&
                <button className="study-save" onClick={saveSources}>Save sources</button>}
              <select aria-label="Read a source" value="" disabled={isOpeningMaterial || !selectedFiles.length}
                onChange={event => {
                  const file = selectedFiles.find(item => item.id === event.target.value);
                  if (file) void handleFileView(file);
                }}>
                <option value="" disabled>{isOpeningMaterial ? 'Opening…' : 'Read a source'}</option>
                {selectedFiles.map(file => <option key={file.id} value={file.id}>{file.name}</option>)}
              </select>
            </>}
            {isMobile && viewingFile && <div role="group" aria-label="Study view">
              <button aria-pressed={mobilePane === 'reader'} onClick={() => setMobilePane('reader')}>Reader</button>
              <button aria-pressed={mobilePane === 'chat'} onClick={() => setMobilePane('chat')}>Chat</button>
            </div>}
          </div>
        )}
        <div className="workspace-main flex-1 flex min-h-0 overflow-hidden">
        {/* PDF Viewer (when file is being viewed) */}
        {viewingFile && !isMobile && isSplitView && (
          <SplitView
            initialLeftWidth={50}
            minLeftWidth={30}
            maxLeftWidth={70}
            leftPanel={
              <div 
                className="flex flex-col h-full overflow-hidden"
                style={{ 
                  background: 'var(--color-bg-tertiary)',
                }}
              >
                <PdfViewer
                  file={viewingFile}
                  onClose={() => setViewingFile(null)}
                  onAskAboutSelection={handleAskAboutSelection}
                  isInline={true}
                  isSplitView={true}
                  onToggleSplitView={() => setIsSplitView(false)}
                  focusPage={viewerFocus?.page}
                  focusRegion={viewerFocus?.bbox && viewerFocus.pageSize
                    ? { bbox: viewerFocus.bbox, pageSize: viewerFocus.pageSize }
                    : undefined}
                />
              </div>
            }
            rightPanel={
              <div 
                className="flex flex-col h-full" 
                style={{ 
                  background: 'var(--color-bg-tertiary)',
                }}
              >
                <CalmChatWindow
                  spaceId={space?.id}
                  files={selectedFiles}
                  model={selectedModel}
                  onModelChange={setSelectedModel}
                  onOpenSources={() => setIsMenuOpen(true)}
                  levelUpEnabled={levelUpEnabled}
                  onToggleLevelUp={setLevelUpEnabled}
                  pendingQuestion={pendingQuestion}
                  onQuestionSent={() => setPendingQuestion('')}
                  onQuizClick={handleGenerateQuiz}
                  onFlashcardsClick={handleGenerateFlashcards}
                  onSourceClick={handleSourceClick}
                />
              </div>
            }
          />
        )}

        {/* Legacy PDF + Chat Layout (when not in split view) */}
        {viewingFile && !isMobile && !isSplitView && (
          <>
            <div 
              className="flex flex-col h-full overflow-hidden" 
              style={{ 
                width: `${pdfWidth}%`,
                background: 'var(--color-bg-tertiary)',
                borderRight: '2px solid var(--color-border-medium)',
              }}
            >
              {/* Split View Toggle Button */}
              <div className="absolute top-14 right-4 z-20">
                <button
                  onClick={() => setIsSplitView(true)}
                  className="p-2 rounded-lg border shadow-lg hover:scale-105 transition-transform"
                  style={{
                    background: 'var(--color-bg-elevated)',
                    borderColor: 'var(--color-border-light)'
                  }}
                  title="Enter split view"
                  aria-label="Enter split view"
                >
                  <Columns2 className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} />
                </button>
              </div>
              <PdfViewer
                file={viewingFile}
                onClose={() => setViewingFile(null)}
                onAskAboutSelection={handleAskAboutSelection}
                isInline={true}
                focusPage={viewerFocus?.page}
                focusRegion={viewerFocus?.bbox && viewerFocus.pageSize
                  ? { bbox: viewerFocus.bbox, pageSize: viewerFocus.pageSize }
                  : undefined}
              />
            </div>

            {/* Resize Handle for PDF */}
            <div
              role="separator"
              tabIndex={0}
              aria-label="Resize document pane"
              aria-orientation="vertical"
              aria-valuemin={30}
              aria-valuemax={70}
              aria-valuenow={pdfWidth}
              onKeyDown={event => {
                const widths: Record<string, number> = {
                  ArrowLeft: pdfWidth - 5, ArrowRight: pdfWidth + 5, Home: 30, End: 70,
                };
                if (event.key in widths) {
                  event.preventDefault();
                  setPdfWidth(Math.max(30, Math.min(70, widths[event.key])));
                }
              }}
              onMouseDown={handlePdfMouseDown}
              className="workspace-resize w-1 cursor-col-resize flex-shrink-0 relative group"
              style={{ zIndex: 10 }}
            >
              <div className="absolute inset-y-0 -left-1 -right-1" />
            </div>
          </>
        )}
        
        {viewingFile && isMobile && (
          <div className="flex-1 min-w-0 overflow-hidden" hidden={mobilePane !== 'reader'}>
            <PdfViewer
              file={viewingFile}
              onClose={() => setViewingFile(null)}
              onAskAboutSelection={handleAskAboutSelection}
              isInline={true}
              focusPage={viewerFocus?.page}
              focusRegion={viewerFocus?.bbox && viewerFocus.pageSize
                ? { bbox: viewerFocus.bbox, pageSize: viewerFocus.pageSize }
                : undefined}
            />
          </div>
        )}

        {/* SplitView already owns its chat pane. */}
        {(!viewingFile || isMobile || !isSplitView) && (
          <div 
            className="flex-1 flex flex-col" 
            style={{ 
              display: viewingFile && isMobile && mobilePane === 'reader' ? 'none' : 'flex',
              minWidth: 0,
              background: 'var(--color-bg-tertiary)',
            }}
          >
            <CalmChatWindow
              spaceId={space?.id}
              files={selectedFiles}
              model={selectedModel}
              onModelChange={setSelectedModel}
              onOpenSources={() => setIsMenuOpen(true)}
              levelUpEnabled={levelUpEnabled}
              onToggleLevelUp={setLevelUpEnabled}
              pendingQuestion={pendingQuestion}
              onQuestionSent={() => setPendingQuestion('')}
              onQuizClick={handleGenerateQuiz}
              onFlashcardsClick={handleGenerateFlashcards}
              onSourceClick={handleSourceClick}
            />
            </div>
        )}
        </div>
        </>
      )}
      
      {generatingFor && (
        <FlashcardGenerator
          documentContent={generatingFor.content || ''}
          documentId={generatingFor.id}
          documentTitle={generatingFor.name}
          onGenerate={handleFlashcardsGenerated}
          onClose={() => setGeneratingFor(null)}
        />
      )}

      {studyingFile && flashcards[studyingFile.id] && (
        <FlashcardDeck
          cards={flashcards[studyingFile.id]}
          onUpdateCard={handleUpdateFlashcard}
          onClose={() => setStudyingFile(null)}
          documentTitle={studyingFile.name}
        />
      )}

      {quizGeneratingFor && (
        <QuizGenerator
          documentTitle={quizGeneratingFor.name}
          onGenerate={handleQuizGenerate}
          onClose={() => setQuizGeneratingFor(null)}
          isLoading={isQuizLoading}
        />
      )}

      {currentQuiz && (
        <QuizTaker
          quiz={currentQuiz}
          onClose={() => setCurrentQuiz(null)}
          onComplete={handleQuizComplete}
        />
      )}

      {summaryFile && currentSummary && (
        <SummaryViewer
          summary={currentSummary}
          documentTitle={summaryFile.name}
          onClose={() => {
            setSummaryFile(null);
            setCurrentSummary(null);
          }}
          onRegenerate={handleSummaryGenerate}
          isLoading={isSummaryLoading}
        />
      )}

      {takeawaysFile && currentTakeaways.length > 0 && (
        <KeyTakeawaysPanel
          takeaways={currentTakeaways}
          documentTitle={takeawaysFile.name}
          onClose={() => {
            setTakeawaysFile(null);
            setCurrentTakeaways([]);
          }}
          onRegenerate={handleTakeawaysGenerate}
          isLoading={isTakeawaysLoading}
        />
      )}
    </div>
  );
};

export default Dashboard;
