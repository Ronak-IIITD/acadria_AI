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
import { useChatModels, ChatModelsContext } from '../hooks/useChatModels';
import { useFlashcards } from '../hooks/useFlashcards';
import { usePurgeDocumentHighlights } from '../hooks/useHighlights';
import { clearDocumentChatHistory } from '../lib/chatHistory';
import { cleanupKey, clearPractice, listPractice, loadPractice, recentKey, savedIds, savePractice,
  type PracticeDraft } from '../lib/studyStorage';
import { clearReaderData } from '../lib/readerStorage';
import { canStudy, documentNotice } from '../lib/documentStatus';
import { Flashcard, Quiz, Summary, studyTitle } from '@/domain/studyTypes';
import { generateQuiz, generateSummary, generateKeyTakeaways } from '@/services/studyToolsService';
import StudyHub from './StudyHub';
import StudyStudio, { type StudyDestination } from './StudyStudio';
import CommandPalette from './CommandPalette';
import ShortcutsHelp from './ShortcutsHelp';
import { attemptDraft, draftFromChat, fileSource, saveItem,
  type Attempt, type Draft, type Item, type Source } from '../services/library';
import { removeSpaceSource, saveSpaceSources, type StudySpace } from './StudySpaces';
import { useUser } from '@clerk/react';




type WorkspaceView='home' | 'study';

function FocusTimer({ onDismiss }: { onDismiss: () => void }) {
  const [deadline] = useState(() => Date.now() + 25 * 60000);
  const [seconds, setSeconds] = useState(25 * 60);
  useEffect(() => {
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(left);
      if (!left) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  return <div className="workspace-alert flex items-center justify-center gap-3 text-sm">
    {seconds > 0 ? <span role="timer">Focus · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
      : <span role="status">Focus session ended.</span>}
    <button className="button-ghost" onClick={onDismiss}>{seconds ? 'Stop timer' : 'Dismiss timer'}</button>
  </div>;
}

const Dashboard: React.FC = () => {
  const { user } = useUser();
  const { models, loading, retry, error: catalogError } = useChatModels();
  const purgeDocumentHighlights = usePurgeDocumentHighlights();
  const [recentIds, setRecentIds] = useState(() => user ? savedIds(recentKey(user.id)) : []);
  const [cleanupIds, setCleanupIds] = useState(() => user ? savedIds(cleanupKey(user.id)) : []);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [listVerified, setListVerified] = useState(false);
  const deleting = useRef(new Set<string>());
  const deleted = useRef(new Set<string>());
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
      setListVerified(true);
      const restored = documents.filter(document => !deleted.current.has(document.id)).map(document => ({
        id: document.id, name: document.filename, size: document.size, content: '',
        type: document.filename.split('.').pop()!.toUpperCase() as StudyFile['type'],
        createdAt: document.created_at ?? undefined,
        status: document.status, coverage: document.coverage, error: document.error,
        sourceVersion: document.source_version ?? undefined,
      }));
      setFiles(current => [...current, ...restored.filter(file => !current.some(existing => existing.id === file.id))]);
      // Retry leaves the user's current selection unchanged.
      if (documentLoadAttempt === 0 && !hasOpenedMaterialRef.current) {
        setSelectedFileIds(current => new Set([...current, ...restored.filter(canStudy).map(file => file.id)]));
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
  const [choice, setSelectedModel] = useState<AiModel>();
  const selectedModel = models.find(model => model.id === choice)?.id ?? models[0]?.id;
  const [viewingFile, setViewingFile] = useState<StudyFile | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string>('');
  const [citationTarget, setCitationTarget] = useState<{
    fileId: string;
    page?: number;
    quote?: string;
    bbox?: [number, number, number, number];
    pageSize?: [number, number];
  } | null>(null);
  
  // Flashcard state
  const [flashcards, setFlashcards, flashcardWarning] = useFlashcards(user?.id);
  const [generatingFor, setGeneratingFor] = useState<StudyFile | null>(null);
  const [studyingFile, setStudyingFile] = useState<StudyFile | null>(null);

  // Quiz state
  const [quizGeneratingFor, setQuizGeneratingFor] = useState<StudyFile | null>(null);
  const [currentQuiz, setCurrentQuiz] = useState<Quiz | null>(null);
  const [quizDraft, setQuizDraft] = useState<PracticeDraft>();
  const [studio, setStudio] = useState<Draft | Item | StudyDestination>();
  const [isQuizLoading, setIsQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState('');
  const [reviewTask, setReviewTask] = useState<Draft>();
  const quizSession = useRef(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [focusTimer, setFocusTimer] = useState(false);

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
  const [railHidden, setRailHidden] = useState(false);
  const [focusChat, setFocusChat] = useState(false);
  const openSources = () => {
    setRailHidden(false);
    if (!window.matchMedia('(min-width: 1280px)').matches) setIsMenuOpen(true);
  };
  useEffect(() => {
    const handleGlobalShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey) return;
      const search = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.shiftKey;
      const help = event.key === '?' && !event.ctrlKey && !event.metaKey;
      if (!search && !help) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]'))) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      event.preventDefault();
      if (search) setPaletteOpen(true);
      else setShortcutsOpen(true);
    };
    window.addEventListener('keydown', handleGlobalShortcut);
    return () => window.removeEventListener('keydown', handleGlobalShortcut);
  }, []);
  const [levelUpEnabled, setLevelUpEnabled] = useState(false);
  const [isSplitView, setIsSplitView] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('home');
  const [space, setSpace] = useState<StudySpace | null>(null);
  const [mobilePane, setMobilePane] = useState<'reader' | 'chat'>('reader');
  const [isOpeningMaterial, setIsOpeningMaterial] = useState(false);
  
  // Resizable panel state
  const [pdfWidth, setPdfWidth] = useState(58);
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

  const handleFilesAdded = (newFiles: StudyFile[]) => {
    setFiles(prevFiles => [...prevFiles, ...newFiles]);
    // Auto-select newly added files
    setSelectedFileIds(prev => {
      const newSet = new Set(prev);
      newFiles.filter(canStudy).forEach(file => newSet.add(file.id));
      return newSet;
    });
  };

  const remember = (id: string, remove = false) => {
    if (!user) return;
    const other = savedIds(recentKey(user.id)).filter(item => item !== id);
    const next = remove ? other : [id, ...other].slice(0, 50);
    setRecentIds(next);
    try { localStorage.setItem(recentKey(user.id), JSON.stringify(next)); }
    catch { setDocumentError({ message: 'Recent materials could not be updated in this browser.' }); }
  };

  const updateCleanup = (ids: string[]) => {
    if (!user) return;
    setCleanupIds(ids);
    try {
      if (ids.length) localStorage.setItem(cleanupKey(user.id), JSON.stringify(ids));
      else localStorage.removeItem(cleanupKey(user.id));
    } catch {
      setDocumentError({ message: 'Could not save annotation cleanup status. Finish cleanup before closing this tab.' });
    }
  };

  const cleanAnnotations = async (ids: string[], remaining: string[] = []) => {
    setCleanupBusy(true);
    for (const id of ids) {
      try { await purgeDocumentHighlights(id); }
      catch { remaining.push(id); }
    }
    updateCleanup(remaining);
    setCleanupBusy(false);
  };

  const handleFileDelete = async (fileId: string) => {
    const file = files.find(item => item.id === fileId);
    if (!user || !file || deleted.current.has(fileId)) return;
    if (deleting.current.size || cleanupBusy) {
      setDocumentError({ message: 'Wait for the current deletion to finish, then try again.' });
      return;
    }
    deleting.current.add(fileId);
    const removed = await deleteDocumentFromBackend(fileId).catch(() => false);
    deleting.current.delete(fileId);
    if (!removed) {
      setDocumentError({ message: 'Could not delete the document. Please try again.' });
      return;
    }
    deleted.current.add(fileId);
    setDocumentError(null);
    remember(fileId, true);
    clearReaderData(user.id, fileId);
    clearPractice(user.id, fileId);
    if (currentQuiz?.documentId === fileId) {
      quizSession.current++;
      setCurrentQuiz(null);
      setQuizDraft(undefined);
    }
    setQuizGeneratingFor(current => current?.id === fileId ? null : current);
    try {
      clearDocumentChatHistory(user?.id, fileId);
      if (user?.id && !removeSpaceSource(user.id, fileId)) throw new Error();
    } catch {
      setDocumentError({ message: 'Source deleted. Clear saved browser data to remove remaining local records.' });
    }
    setSpace(current => current && ({ ...current, ids: current.ids.filter(id => id !== fileId) }));
    setPendingQuestion('');
    setViewingFile(current => current?.id === fileId ? null : current);
    setFiles(prevFiles => prevFiles.filter(f => f.id !== fileId));
    setReviewTask(task => task?.sources[0]?.document_id === fileId ? undefined : task);
    // Remove from selected files
    setSelectedFileIds(prev => {
      const newSet = new Set(prev);
      newSet.delete(fileId);
      return newSet;
    });
    // Also delete associated flashcards
    setFlashcards(current => {
      const next = { ...current };
      delete next[fileId];
      return next;
    });
    if (file.type === 'PDF') {
      const pending = [...new Set([...cleanupIds, fileId])];
      updateCleanup(pending);
      await cleanAnnotations([fileId], pending.filter(id => id !== fileId));
    }
  };

  const handleFileView = async (file: StudyFile) => {
    if (!canStudy(file)) {
      setViewingFile(null);
      setSelectedFileIds(new Set());
      setSpace(null);
      setWorkspaceView('study');
      openSources();
      setDocumentError({ message: documentNotice(file) || 'This material is unavailable.' });
      return;
    }
    const openingFromHome = workspaceView === 'home';

    if (openingMaterialRef.current) return;

    openingMaterialRef.current = true;
    setIsOpeningMaterial(true);

    try {
      const loaded = file.content
        ? file
        : { ...file, content: await download(file) };
      if (deleted.current.has(file.id)) return;
      setFiles(current =>
        current.map(existing => (existing.id === loaded.id ? loaded : existing))
      );
      setViewingFile(loaded);
      setCitationTarget(null);
      setFocusChat(false);
      setMobilePane('reader');
      setDocumentError(null);
      remember(file.id);

      if (openingFromHome) {
        setSpace(null);
        hasOpenedMaterialRef.current = true;
        setSelectedFileIds(new Set([loaded.id]));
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
    if (!file || !canStudy(file) || (source.source_version ?? undefined) !== file.sourceVersion) {
      setDocumentError({ message: 'This source version is unavailable. Ask again with the current material selected.' });
      return;
    }
    try {
      const loaded = file.content ? file : { ...file, content: await download(file) };
      if (deleted.current.has(file.id)) return;
      setFiles(current => current.map(existing => existing.id === loaded.id ? loaded : existing));
      setCitationTarget({
        fileId: loaded.id,
        page: source.page_index != null ? source.page_index + 1 : source.page,
        quote: source.quote,
        bbox: source.bbox,
        pageSize: source.page_size,
      });
      setViewingFile(loaded);
      if (workspaceView === 'home') {
        setSpace(null);
        hasOpenedMaterialRef.current = true;
        setSelectedFileIds(new Set([loaded.id]));
      }
      setWorkspaceView('study');
      setFocusChat(false);
      setMobilePane('reader');
      setDocumentError(null);
      remember(file.id);
    } catch (error) {
      setDocumentError({ message: error instanceof Error ? error.message : 'Could not open the cited source.' });
    }
  };

  const handleFileToggle = (fileId: string) => {
    if (!files.some(file => file.id === fileId && canStudy(file))) return;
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
    if (selectedFiles.length === files.filter(canStudy).length) {
      // Deselect all
      setSelectedFileIds(new Set());
    } else {
      // Select all
      setSelectedFileIds(new Set(files.filter(canStudy).map(f => f.id)));
    }
  };

  // Get only selected files for AI chat
  const selectedFiles = files.filter(f => canStudy(f) && selectedFileIds.has(f.id));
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
  const lastRead = files.find(file => file.id === recentIds[0] && canStudy(file));
  const openSpace = (next: StudySpace) => {
    if (openingMaterialRef.current) return;
    hasOpenedMaterialRef.current = true;
    setSpace(next);
    setSelectedFileIds(new Set(files.filter(file => canStudy(file) && next.ids.includes(file.id)).map(file => file.id)));
    setViewingFile(null);
    setCitationTarget(null);
    setDocumentError(null);
    setWorkspaceView('study');
  };

  const handleAskAboutSelection = (question: string) => {
    setPendingQuestion(question);
    setMobilePane('chat');
  };

  const handleAskTutor = (question: string, sources: Source[]) => {
    const documents = sources.map(ref => files.find(file => canStudy(file) && file.id === ref.document_id &&
      (file.sourceVersion ?? undefined) === (ref.source_version ?? undefined)));
    if (!sources.length || documents.some(file => !file)) {
      setDocumentError({ message: 'This source version is unavailable. Ask again with the current material selected.' });
      return;
    }
    if (workspaceView === 'home') {
      setSpace(null);
      setViewingFile(null);
    }
    setSelectedFileIds(new Set(documents.map(file => file!.id)));
    setStudio(undefined);
    setPendingQuestion(question);
    setMobilePane('chat');
    setWorkspaceView('study');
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
  const startPractice = (file: StudyFile, draft: PracticeDraft) => {
    if (!user) return;
    quizSession.current++;
    setIsQuizLoading(false);
    setQuizError('');
    setQuizGeneratingFor(null);
    setQuizDraft(draft);
    setCurrentQuiz({
      id: crypto.randomUUID(), documentId: file.id, userId: user.id,
      questions: draft.questions, totalQuestions: draft.questions.length,
    });
  };

  const handleGenerateQuiz = (file: StudyFile) => {
    const draft = user
      ? loadPractice({ owner: user.id, documentId: file.id, version: file.sourceVersion ?? 'original' })
      : undefined;
    if (draft) {
      startPractice(file, draft);
      return;
    }
    quizSession.current++;
    setQuizError('');
    setQuizDraft(undefined);
    setQuizGeneratingFor(file);
  };

  function closeQuizGenerator() {
    quizSession.current++;
    setIsQuizLoading(false);
    setQuizGeneratingFor(null);
  }

  const handleQuizGenerate = async (count: number, difficulty: 'easy' | 'medium' | 'hard' | 'mixed') => {
    if (!quizGeneratingFor || isQuizLoading) return;

    const session = quizSession.current;
    setQuizError('');
    setIsQuizLoading(true);
    try {
      const quiz = await generateQuiz(quizGeneratingFor.id, count, difficulty);
      if (session !== quizSession.current) return;
      setQuizDraft(undefined);
      setCurrentQuiz(quiz);
      setQuizGeneratingFor(null);
    } catch (error) {
      if (session === quizSession.current) {
        setQuizError(error instanceof Error ? error.message : 'Could not generate a quiz. Retry or write your own.');
      }
    } finally {
      if (session === quizSession.current) setIsQuizLoading(false);
    }
  };

  const handleQuizComplete = async (attempt: Attempt) => {
    const file = files.find(f => f.id === currentQuiz?.documentId);
    if (!file) throw new Error('Source unavailable');
    const session = quizSession.current;
    const sources = [fileSource(file)];
    setReviewTask(undefined);
    await saveItem(attemptDraft(file.name, sources, attempt));
    if (user?.id) clearPractice(user.id, file.id);
    if (!attempt.missed.length || session !== quizSession.current || deleted.current.has(file.id)) return;
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const due = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()]
      .map(part => String(part).padStart(2, '0')).join('-');
    setReviewTask({
      kind: 'task', title: studyTitle(`Review missed questions: ${file.name}`), sources,
      body: attempt.missed.map(q => q.question).join('\n\n'), data: { due },
    });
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
      setDocumentError({ message: error instanceof Error ? error.message : 'Failed to generate summary. Please try again.' });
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
      setDocumentError({ message: error instanceof Error ? error.message : 'Failed to generate key takeaways. Please try again.' });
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
  
  const cardCounts = Object.fromEntries(Object.entries(flashcards).map(([id, cards]) => [id, cards.length]));
  const practiceCandidate = user ? listPractice(user.id).map(({ scope, draft }) => {
    const file = files.find(item => item.id === scope.documentId && canStudy(item) &&
      (item.sourceVersion ?? 'original') === scope.version);
    return file ? { file, draft } : undefined;
  }).find(entry => entry) : undefined;
  const saveQuizDraft = (draft: PracticeDraft) => {
    const file = currentQuiz && files.find(item => item.id === currentQuiz.documentId);
    if (!user || !file) return;
    savePractice({ owner: user.id, documentId: file.id, version: file.sourceVersion ?? 'original' }, draft);
  };
  const chatPane = selectedModel ? (
    <ChatModelsContext.Provider value={models}>
      <CalmChatWindow
        spaceId={space?.id}
        files={selectedFiles}
        model={selectedModel}
        onModelChange={setSelectedModel}
        onOpenSources={openSources}
        onTakeawaysClick={handleGenerateKeyTakeaways}
        onStudy={handleStudyFlashcards}
        cardCounts={cardCounts}
        focused={focusChat}
        onFocusToggle={viewingFile && !isMobile && !isSplitView ? () => setFocusChat(value => !value) : undefined}
        levelUpEnabled={levelUpEnabled}
        onToggleLevelUp={setLevelUpEnabled}
        pendingQuestion={pendingQuestion}
        onQuestionSent={() => setPendingQuestion('')}
        onQuizClick={handleGenerateQuiz}
        onFlashcardsClick={handleGenerateFlashcards}
        onSourceClick={handleSourceClick}
        onSaveNote={message => setStudio(draftFromChat(message))}
      />
    </ChatModelsContext.Provider>
  ) : (
    <div className="p-6 text-sm" role="status">
      {loading ? 'Loading chat models…' : <>
        {catalogError ?? 'No free chat model is configured on the server.'}
        <button onClick={retry} className="ml-3 underline">Retry</button>
      </>}
    </div>
  );

  return (
    <div className="workspace content-container flex flex-col h-full" data-study={workspaceView === 'study'} data-collapsed={railHidden}>
      {/* Chat Header */}
      {workspaceView === 'study' && <ChatHeader
        onProgressClick={() => setStudio('Progress')}
        onStudio={() => setStudio('Library')}
        title={space?.name || viewingFile?.name}
        onSplit={viewingFile && !isMobile && !isSplitView ? () => {
          setFocusChat(false);
          setIsSplitView(true);
        } : undefined}
        onMenuClick={() => {
          if (window.matchMedia('(min-width: 1280px)').matches) setRailHidden(value => !value);
          else openSources();
        }}
        onHome={() => {
          setIsMenuOpen(false);
          setWorkspaceView('home');
        }}
        onSearch={() => setPaletteOpen(true)}
        onShortcuts={() => setShortcutsOpen(true)}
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
        flashcardCounts={cardCounts}
        onGenerateFlashcards={handleGenerateFlashcards}
        onStudyFlashcards={handleStudyFlashcards}
        onGenerateQuiz={handleGenerateQuiz}
        onGenerateSummary={handleGenerateSummary}
        onGenerateTakeaways={handleGenerateKeyTakeaways}
      />
      </div>

      {focusTimer && <FocusTimer onDismiss={() => setFocusTimer(false)} />}
      {reviewTask && !currentQuiz && !quizGeneratingFor && (
        <div role="status" className="workspace-alert flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
          <span className="truncate">{reviewTask.title}</span>
          <button className="button-ghost" onClick={() => { setStudio(reviewTask); setReviewTask(undefined); }}>
            Schedule review
          </button>
          <button className="button-ghost" onClick={() => setReviewTask(undefined)}>Dismiss</button>
        </div>
      )}
      {flashcardWarning && <p className="workspace-notice px-4 py-2 text-sm" role="status">{flashcardWarning}</p>}
      {listVerified && !cleanupBusy && cleanupIds.length > 0 && (
        <div role="alert" className="workspace-alert px-4 py-2 text-sm">
          PDF annotation cleanup is incomplete.
          <button className="ml-3 underline" disabled={isLoadingDocuments} onClick={() => {
            if (!deleting.current.size) void cleanAnnotations(cleanupIds.filter(id => !files.some(file => file.id === id)));
          }}>Retry annotation cleanup</button>
        </div>
      )}
      {workspaceView === 'study' && selectedFiles.some(file => file.status === 'partial') && (
        <p className="workspace-notice px-4 py-2 text-sm" role="status">Some sources are partially indexed. Answers may omit material.</p>
      )}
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
        <div role="status" className="workspace-notice px-4 py-3 text-sm" style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}>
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
                  onStudio={setStudio}
                  studioOpen={!!studio}
                  onSearch={() => setPaletteOpen(true)}
                  onShortcuts={() => setShortcutsOpen(true)}
                  files={files}
                  recentIds={recentIds}
                  resume={viewingFile ? { name: viewingFile.name, open: () => {
                    setMobilePane('reader');
                    setFocusChat(false);
                    setWorkspaceView('study');
                   }} : lastRead ? { name: lastRead.name, open: () => void handleFileView(lastRead) } : undefined}
                  practice={practiceCandidate ? {
                    name: practiceCandidate.file.name,
                    open: () => startPractice(practiceCandidate.file, practiceCandidate.draft),
                  } : undefined}
                  isLoading={isLoadingDocuments}
                  onFilesAdded={handleFilesAdded}
                  onOpenMaterial={handleFileView}
                  onOpenSpace={openSpace}
              />
          </div>
      ) : (
        <>
        {(space || (isMobile && viewingFile)) && (
          <div className="study-context">
            {space && <>
              <strong className="truncate" title={space.goal || space.name}>{space.goal || space.name}</strong>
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
              <button aria-pressed={mobilePane === 'chat'} onClick={() => setMobilePane('chat')}>Study</button>
            </div>}
          </div>
        )}
        <div ref={containerRef} className="workspace-main flex-1 flex min-h-0 overflow-hidden">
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
                  ownerId={user?.id} sourceVersion={viewingFile.sourceVersion ?? 'original'}
                  file={viewingFile}
                  onClose={() => setViewingFile(null)}
                  onAskAboutSelection={handleAskAboutSelection}
                  isInline={true}
                  isSplitView={true}
                  onToggleSplitView={() => setIsSplitView(false)}
                  focusPage={viewerFocus?.page}
                  focusQuote={viewerFocus?.quote}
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
                {chatPane}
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
                display: focusChat ? 'none' : 'flex',
                width: `${pdfWidth}%`,
                background: 'var(--color-bg-tertiary)',
              }}
            >
              <PdfViewer
                ownerId={user?.id} sourceVersion={viewingFile.sourceVersion ?? 'original'}
                file={viewingFile}
                onClose={() => setViewingFile(null)}
                onAskAboutSelection={handleAskAboutSelection}
                isInline={true}
                focusPage={viewerFocus?.page}
                focusQuote={viewerFocus?.quote}
                focusRegion={viewerFocus?.bbox && viewerFocus.pageSize
                  ? { bbox: viewerFocus.bbox, pageSize: viewerFocus.pageSize }
                  : undefined}
              />
            </div>

            {/* Resize Handle for PDF */}
            <div
              role="separator"
              hidden={focusChat}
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
              ownerId={user?.id} sourceVersion={viewingFile.sourceVersion ?? 'original'}
              file={viewingFile}
              onClose={() => setViewingFile(null)}
              onAskAboutSelection={handleAskAboutSelection}
              isInline={true}
              focusPage={viewerFocus?.page}
              focusQuote={viewerFocus?.quote}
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
            {chatPane}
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
          key={quizGeneratingFor.id}
          documentTitle={quizGeneratingFor.name}
          onGenerate={handleQuizGenerate}
          generationError={quizError}
          onManual={user ? questions => {
            setQuizDraft(undefined);
            setCurrentQuiz({ id: crypto.randomUUID(), documentId: quizGeneratingFor.id, userId: user.id,
              questions, totalQuestions: questions.length });
            setQuizGeneratingFor(null);
          } : undefined}
          onClose={closeQuizGenerator}
          isLoading={isQuizLoading}
        />
      )}

      {studio && <StudyStudio initial={studio} files={files} selected={workspaceView === 'study' ? selectedFiles : []}
        onAdded={handleFilesAdded} onAskTutor={handleAskTutor}
        goal={workspaceView === 'study' ? space?.goal : undefined}
        onSource={handleSourceClick} onClose={() => setStudio(undefined)} />}
      {paletteOpen && <CommandPalette
        files={files}
        ownerId={user?.id}
        onClose={() => setPaletteOpen(false)}
        onOpenFile={file => { void handleFileView(file); }}
        onOpenSpace={openSpace}
        onOpenStudio={item => setStudio(item)}
        onFocusStart={focusTimer ? undefined : () => setFocusTimer(true)}
        onOpenProgress={() => setStudio('Progress')}
        onHome={() => {
          setIsMenuOpen(false);
          setWorkspaceView('home');
        }}
        onShortcuts={() => setShortcutsOpen(true)}
      />}
      {shortcutsOpen && <ShortcutsHelp onClose={() => setShortcutsOpen(false)} />}
      {currentQuiz && (
        <QuizTaker
          key={currentQuiz.id}
          quiz={currentQuiz}
          initialDraft={quizDraft}
          onDraftChange={saveQuizDraft}
          onClose={() => { setCurrentQuiz(null); setQuizDraft(undefined); }}
          onRecord={handleQuizComplete}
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

function download(file: StudyFile) {
  return file.sourceVersion ? getDocumentContent(file.id, file.sourceVersion) : getDocumentContent(file.id);
}
