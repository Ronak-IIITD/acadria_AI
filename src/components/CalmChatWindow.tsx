import { useState, useRef, useEffect, useEffectEvent, useLayoutEffect, useCallback, lazy, Suspense, FC } from 'react';
import { useAuth } from '@clerk/react';
import type { ChatMessage, SourceReference, StudyFile } from '../types';
import { AiModel, isOpenRouterModel } from '../types';
import { getAiResponse, getAiSummary } from '../services/geminiService';
import { conversationKey, clearSpaceChatHistory } from '../lib/chatHistory';
import AIAvatarIcon from './icons/AIAvatarIcon';
import SearchIcon from './icons/SearchIcon';
import CloseIcon from './icons/CloseIcon';
import ChatSummaryDialog from './ChatSummaryDialog';
import FileIcon from './FileIcon';
import StudyToolsBar from './StudyToolsBar';
import SourceChoices from './SourceChoices';
import WorkspaceDialog from './WorkspaceDialog';
import ChatInputArea, { MAX_INPUT_LENGTH } from './ChatInputArea';
import SpotlightCard from './SpotlightCard';
import { ArrowUpRight, BookOpen, Network, MessageCircleQuestion, MessageCircle, Search, Maximize, Minimize } from 'lucide-react';

const AiMessageRenderer = lazy(() => import('./AiMessageRenderer'));

interface ChatWindowProps {
  spaceId?: string;
  files: StudyFile[];
  model: AiModel;
  onModelChange: (model: AiModel) => void;
  levelUpEnabled: boolean;
  onToggleLevelUp: (enabled: boolean) => void;
  pendingQuestion?: string;
  onQuestionSent?: () => void;
  onQuizClick?: (file: StudyFile) => void;
  onFlashcardsClick?: (file: StudyFile) => void;
  onTakeawaysClick?: (file: StudyFile) => void;
  cardCounts?: Record<string, number>;
  onStudy?: (file: StudyFile) => void;
  focused?: boolean;
  onFocusToggle?: () => void;
  onOpenSources?: () => void;
  onSourceClick?: (source: SourceReference) => void;
}

// Type definitions for the Web Speech API
interface SpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onend: (() => void) | null;
  onerror: ((event: any) => void) | null;
  onresult: ((event: any) => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition: { new(): SpeechRecognition };
    webkitSpeechRecognition: { new(): SpeechRecognition };
  }
}


const messageSearchText = (message: ChatMessage): string => [
  message.text,
  ...(message.blocks ?? []).map(block => block.value),
  ...(message.followUpSuggestions ?? []).flatMap(suggestion => [suggestion.displayText, suggestion.query]),
].join(' ');
const starters = [
  { title: 'See the big picture', detail: 'Start with the essentials', icon: BookOpen, question: 'Give me an overview of the most important ideas in my selected sources.' },
  { title: 'Connect the ideas', detail: 'Find what fits together', icon: Network, question: 'How do the main ideas in my selected sources connect? Explain with an example.' },
  { title: 'Go a little deeper', detail: 'Make the difficult parts click', icon: MessageCircleQuestion, question: 'Explain the most challenging concept in my selected sources, step by step.' },
];

const WelcomeState: FC<{ hasSources?: boolean; onStart: (question: string) => void; onOpenSources?: () => void }> = ({ hasSources = false, onStart, onOpenSources }) => (
  <div className="workspace-welcome">
    <div className="workspace-welcome-mark" aria-hidden="true"><AIAvatarIcon className="h-7 w-7" /></div>
    <h2>What would you like <em>to learn?</em></h2>
    <p>{hasSources
      ? 'Ask about your sources or choose a question to edit.'
      : 'Choose the notes or readings you want to ask about.'}</p>
    {hasSources ? (
      <div className="workspace-starters">
        {starters.map(({ title, detail, icon: Icon, question }) => (
          <SpotlightCard key={title}>
            <button onClick={() => onStart(question)} className="workspace-starter">
              <Icon size={20} aria-hidden="true" />
              <span><strong>{title}</strong><span>{detail}</span></span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </SpotlightCard>
        ))}
      </div>
    ) : (
      <button className="workspace-add-sources" onClick={onOpenSources}><BookOpen size={18} aria-hidden="true" /> Choose your sources <ArrowUpRight size={16} aria-hidden="true" /></button>
    )}
  </div>
);

const CalmChatWindow: FC<ChatWindowProps> = props => {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const owner = isLoaded && isSignedIn ? userId : null;
  const historyKey = conversationKey(owner, props.spaceId, props.files);
  useEffect(() => {
    if (!props.files.length) clearSpaceChatHistory(owner, props.spaceId);
  }, [props.files.length, owner, props.spaceId]);
  return <Conversation key={historyKey} {...props} userId={owner} historyKey={historyKey} />;
};

const Conversation: FC<ChatWindowProps & { userId?: string | null; historyKey: string | null }> = ({
  userId,
  historyKey,
  files, 
  model,
  onModelChange,
  levelUpEnabled,
  onToggleLevelUp,
  pendingQuestion, 
  onQuestionSent,
  onQuizClick,
  onFlashcardsClick,
  onTakeawaysClick, cardCounts, onStudy, focused, onFocusToggle,
  onOpenSources,
  onSourceClick
}) => {
  const contextKey = import.meta.env.VITE_RAG_V2_PLANNING_ENABLED === 'true' ? historyKey : null;
  const recentQuestionsRef = useRef<{ key: string | null; questions: string[] }>({ key: null, questions: [] });
  useLayoutEffect(() => {
    const context = { key: contextKey, questions: [] as string[] };
    recentQuestionsRef.current = context;
    return () => {
      if (recentQuestionsRef.current === context) {
        recentQuestionsRef.current = { key: null, questions: [] };
      }
    };
  }, [contextKey]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [learning, setLearning] = useState(files.length > 0);
  const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false);
  type Practice = 'quiz' | 'flashcards' | 'takeaways';
  const [practice, setPractice] = useState<Practice | null>(null);
  const startPractice = (tool: Practice, file = files.length === 1 ? files[0] : undefined) => {
    if (!file) {
      setPractice(tool);
      return;
    }
    setPractice(null);
    if (tool === 'quiz') onQuizClick?.(file);
    else if (tool === 'takeaways') onTakeawaysClick?.(file);
    else onFlashcardsClick?.(file);
  };
  const [summaryView, setSummaryView] = useState<'options' | 'selectFile'>('options');
  const isListeningRef = useRef(false);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const textPrefixRef = useRef('');
  const pendingQuestionRef = useRef<{ question?: string; sent: boolean }>({ sent: false });

  // Scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // The keyed conversation remounts on owner, space, source or version changes.
  useEffect(() => {
    if (!historyKey) return;
    try {
      const saved = localStorage.getItem(historyKey);
      if (saved) {
        const items = JSON.parse(saved);
        if (Array.isArray(items)) {
          const restored = items.filter(message => message && !message.isTyping);
          setMessages(restored);
          if (restored.length) setLearning(false);
        }
      }
    } catch {
      console.warn('Could not restore this conversation.');
    }
  }, [historyKey]);

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognitionAPI) {
      const recognitionInstance = new SpeechRecognitionAPI();
      recognitionInstance.continuous = true;
      recognitionInstance.interimResults = true;
      recognitionInstance.lang = 'en-US';

      recognitionInstance.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map((result: any) => result[0])
          .map((result: any) => result.transcript)
          .join('');
        
        const prefix = textPrefixRef.current;
        const separator = prefix.length > 0 && !/\s$/.test(prefix) ? ' ' : '';
        setInput(prefix + separator + transcript);
      };
      
      recognitionInstance.onend = () => {
        isListeningRef.current = false;
        if (textareaRef.current) {
          textareaRef.current.focus();
        }
      };

      recognitionInstance.onerror = (event) => {
        console.error('Speech recognition error', event.error);
        isListeningRef.current = false;
      };
      
      recognitionRef.current = recognitionInstance;
      return () => {
        recognitionInstance.onresult = null;
        recognitionInstance.onend = null;
        recognitionInstance.onerror = null;
        recognitionRef.current = null;
        isListeningRef.current = false;
        recognitionInstance.stop();
      };
    }
  }, []);

  // Save messages
  useEffect(() => {
    if (!historyKey || !messages.length || messages.some(message => message.isTyping)) return;
    try {
      localStorage.setItem(historyKey, JSON.stringify(messages));
    } catch {
      console.warn('Could not save this conversation to browser storage.');
    }
  }, [historyKey, messages]);

  // Auto-scroll
  useLayoutEffect(() => {
    if (!searchQuery) {
      scrollToBottom();
    }
  }, [messages, searchQuery]);

  const handleSend = useCallback(async (messageToSend?: string) => {
    if (model === AiModel.PPLX_DECIDER_V1_3) return;
    const textToSend = messageToSend || input;
    if (textToSend.trim() === '' || isLoading || textToSend.length > MAX_INPUT_LENGTH) return;
    setLearning(false);
    setSearchOpen(false);
    setSearchQuery('');
    const context = recentQuestionsRef.current;
    const recentQuestions = context.key && context.key === contextKey
      ? context.questions.filter(question => question !== textToSend)
      : [];

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      text: textToSend,
      sender: 'user',
      timestamp: Date.now(),
    };
    
    setMessages(prev => [...prev, userMessage]);
    
    if (!messageToSend) {
      setInput('');
    }
    
    setIsLoading(true);

    const typingIndicator: ChatMessage = {
      id: `ai-typing-${Date.now()}`,
      text: '',
      sender: 'ai',
      isTyping: true,
      timestamp: Date.now(),
    };
    setMessages(prev => [...prev, typingIndicator]);

    try {
      console.log('📤 [CalmChat] Sending question to AI');
      console.log('🤖 [CalmChat] Using model:', model);
      console.log('🚀 [CalmChat] Level Up+ mode:', levelUpEnabled ? 'ENABLED' : 'disabled');
      const { blocks, suggestions: followUpSuggestions, sources, metadata } = await getAiResponse(
        textToSend, 
        files, 
        false,
        model,  // ← Pass selected model to API
        levelUpEnabled,  // ← NEW: Pass Level Up+ mode to API
        userId && recentQuestions.length ? { userId, questions: recentQuestions } : undefined
      );
      if (context.key && context.key === contextKey && recentQuestionsRef.current === context) {
        context.questions = [...context.questions, textToSend].slice(-3);
      }
      
      console.log('📥 [CalmChat] Received response');
      
      // Log context quality information
      if (metadata?.context_quality !== undefined) {
        const quality = metadata.context_quality;
        if (quality >= 0.7) {
          console.log('✅ High quality context retrieved:', quality.toFixed(2));
        } else if (quality >= 0.3) {
          console.log('⚠️ Medium quality context retrieved:', quality.toFixed(2));
        } else {
          console.warn('❌ Low quality context:', quality.toFixed(2));
        }
      }
      
      if (!blocks || blocks.length === 0) {
        console.warn('⚠️ [CalmChat] Received empty blocks array!');
      }
      
      const aiMessage: ChatMessage = {
        id: `ai-${Date.now()}`,
        text: '', // Legacy field, kept for compatibility
        blocks: blocks,
        sender: 'ai',
        timestamp: Date.now(),
        followUpSuggestions,
        sources,
        metadata, // Include metadata for potential UI display
      };

      setMessages(prev => prev.filter(m => !m.isTyping).concat(aiMessage));
    } catch (error) {
      console.error("Failed to get AI response");
      let message = "I'm having trouble connecting right now. Please try again in a moment.";
      if (isOpenRouterModel(model) && error instanceof Error &&
          'errorType' in error && typeof error.errorType === 'string' &&
          ['provider_configuration', 'provider_timeout', 'provider_error', 'model_unavailable', 'model_overload'].includes(error.errorType)) {
        const originalMessage = 'originalMessage' in error ? error.originalMessage : undefined;
        message = typeof originalMessage === 'string' && originalMessage.trim()
          ? originalMessage
          : error.message.trim() || message;
      }
      const errorMessage: ChatMessage = {
        id: `ai-error-${Date.now()}`,
        text: message,
        blocks: [{ type: 'text', value: message }],
        sender: 'ai',
        timestamp: Date.now(),
      };
      setMessages(prev => prev.filter(m => !m.isTyping).concat(errorMessage));
    } finally {
      setIsLoading(false);
    }
  }, [input, isLoading, files, model, levelUpEnabled, contextKey, userId]);

  const sendPendingQuestion = useEffectEvent((question: string) => {
    void handleSend(question);
    onQuestionSent?.();
  });

  useEffect(() => {
    if (pendingQuestionRef.current.question !== pendingQuestion) {
      pendingQuestionRef.current = { question: pendingQuestion, sent: false };
    }
    if (!pendingQuestion?.trim() || pendingQuestionRef.current.sent || isLoading) return;
    setInput(pendingQuestion);
    textareaRef.current?.focus();
    const timeout = setTimeout(() => {
      // Mark before sending: loading and callback changes must not resend this question.
      pendingQuestionRef.current.sent = true;
      sendPendingQuestion(pendingQuestion);
    }, 100);
    return () => clearTimeout(timeout);
  }, [pendingQuestion, isLoading]);

  const handleRequestSummary = useCallback(async (type: 'chat' | 'document', file?: StudyFile) => {
    setLearning(false);
    setSearchQuery('');
    setSearchOpen(false);
    setIsSummaryModalOpen(false);
    
    let userMessageText = '';
    let contentToSummarize: ChatMessage[] | StudyFile;

    if (type === 'chat') {
      userMessageText = "Show a recap of this conversation.";
      contentToSummarize = messages;
    } else if (file) {
      userMessageText = `Please summarize the document: "${file.name}"`;
      contentToSummarize = file;
    } else {
      return;
    }

    const userMessage: ChatMessage = {
      id: `user-summary-${Date.now()}`,
      text: userMessageText,
      sender: 'user',
      timestamp: Date.now(),
    };
    
    setMessages(prev => [...prev, userMessage]);
    setIsLoading(true);

    const typingIndicator: ChatMessage = {
      id: `ai-typing-${Date.now()}`,
      text: '',
      sender: 'ai',
      isTyping: true,
      timestamp: Date.now(),
    };
    setMessages(prev => [...prev, typingIndicator]);

    try {
      const { blocks } = await getAiSummary(type, contentToSummarize);
      
      const aiMessage: ChatMessage = {
        id: `ai-summary-${Date.now()}`,
        text: '', // Legacy field
        blocks: blocks,
        sender: 'ai',
        timestamp: Date.now(),
      };

      setMessages(prev => prev.filter(m => !m.isTyping).concat(aiMessage));
    } catch {
      console.error("Failed to get AI summary");
      const errorMessage: ChatMessage = {
        id: `ai-error-${Date.now()}`,
        text: "Sorry, I couldn't generate the summary. Please try again.",
        blocks: [{ type: 'text', value: "Sorry, I couldn't generate the summary. Please try again." }],
        sender: 'ai',
        timestamp: Date.now(),
      };
      setMessages(prev => prev.filter(m => !m.isTyping).concat(errorMessage));
    } finally {
      setIsLoading(false);
      setSummaryView('options');
    }
  }, [messages]);

  const handleToggleListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;

    if (isListeningRef.current) {
      recognition.stop();
    } else {
      textPrefixRef.current = input;
      recognition.start();
      isListeningRef.current = true;
    }
  }, [input]);
  
  const placeholderText = files.length ? 'Ask anything' : 'Choose a source to start chatting';

  const query = searchQuery.trim().toLowerCase();
  const filteredMessages = query
    ? messages.filter(message => messageSearchText(message).toLowerCase().includes(query))
    : messages;

  if (files.length === 0 && messages.length > 0) {
    setMessages([]);
  }

  return (
    <div className="chat-container">
      <div className="study-tabs" role="group" aria-label="Study panels">
        <button aria-pressed={!learning} onClick={() => setLearning(false)}>
          <MessageCircle size={16} aria-hidden="true" />Chat
        </button>
        <button aria-pressed={learning} disabled={!files.length} onClick={() => setLearning(true)}>
          <span className="learn-dot" />Learn Tab
        </button>
        <div className="flex-1" />
        {!!messages.length && <button aria-label="Search conversation" aria-expanded={!learning && searchOpen}
          onClick={() => {
            setSearchOpen(learning || !searchOpen);
            setLearning(false);
            setSearchQuery('');
          }}><Search size={16} /></button>}
        {onFocusToggle && <button aria-label={focused ? 'Show reader' : 'Focus study panel'} onClick={onFocusToggle}>
          {focused ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>}
      </div>
      {learning && <StudyToolsBar
        files={files} cardCounts={cardCounts} onStudy={onStudy}
        onTakeawaysClick={() => startPractice('takeaways')}
        onDraft={question => {
          setLearning(false);
          if (!input.trim()) setInput(question);
          textareaRef.current?.focus();
        }}
        onQuizClick={() => startPractice('quiz')}
        onFlashcardsClick={() => startPractice('flashcards')}
        onSummaryClick={() => {
          setSummaryView('options');
          setIsSummaryModalOpen(true);
        }}
      />}
      
      {/* Search Bar */}
      {!learning && searchOpen && messages.length > 0 && (
        <div className="workspace-search relative px-6">
          <div className="absolute inset-y-0 left-10 flex items-center pointer-events-none">
            <SearchIcon className="h-4 w-4 text-secondary " />
          </div>
          <input
            type="text"
            autoFocus
            onKeyDown={event => {
              if (event.key === 'Escape') {
                setSearchQuery('');
                setSearchOpen(false);
                textareaRef.current?.focus();
              }
            }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversation..."
            aria-label="Search conversation"
            className="w-full chat-input py-3 pl-11 pr-12 text-sm"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 right-10 flex items-center button-icon"
              aria-label="Clear search"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Messages Area */}
      <div 
        ref={scrollContainerRef} 
        hidden={learning}
        className="workspace-messages flex-grow min-h-0 overflow-y-auto space-y-6"
      >
        {filteredMessages.length === 0 && files.length === 0 ? (
          <WelcomeState onStart={setInput} onOpenSources={onOpenSources} />
        ) : filteredMessages.length === 0 && searchQuery.trim() ? (
          <div className="flex items-center justify-center h-full">
            <p className="text-center text-sm text-secondary ">
              No messages found for "<strong>{searchQuery}</strong>"
            </p>
          </div>
        ) : filteredMessages.length === 0 ? (
          <WelcomeState hasSources onStart={question => {
            setInput(question);
            textareaRef.current?.focus();
          }} />
        ) : (
          filteredMessages.map((msg) => (
            <div 
              key={msg.id}
              className={`chat-message ${msg.sender === 'user' ? 'chat-message-user' : ''}`}
              style={{ animationDelay: '0ms' }}
            >
              {msg.sender === 'ai' && (
                <div className="chat-avatar">
                  <AIAvatarIcon className="h-5 w-5" />
                </div>
              )}
              <div className={`flex flex-col gap-3 ${msg.sender === 'ai' ? 'flex-1 min-w-0' : ''}`}>
                <div className={`chat-bubble ${msg.sender === 'user' ? 'chat-bubble-user' : 'chat-bubble-ai'}`}>
                  {msg.isTyping ? (
                    <div role="status" aria-label="Writing an answer" className="flex items-center space-x-2 py-1">
                      <span className="h-2 w-2 rounded-full bg-control  animate-typing-bounce"></span>
                      <span className="h-2 w-2 rounded-full bg-control  animate-typing-bounce [animation-delay:0.2s]"></span>
                      <span className="h-2 w-2 rounded-full bg-control  animate-typing-bounce [animation-delay:0.4s]"></span>
                    </div>
                  ) : msg.sender === 'ai' ? (
                    <div className="markdown-content">
                      {msg.blocks && msg.blocks.length > 0 ? (
                        <Suspense fallback={<p role="status">Formatting answer…</p>}>
                          <AiMessageRenderer blocks={msg.blocks} />
                        </Suspense>
                      ) : (
                        <p className="text-secondary ">No response generated</p>
                      )}
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                  )}
                </div>
                
                {!msg.isTyping && msg.timestamp && (
                  <p className={`text-xs text-secondary  ${msg.sender === 'user' ? 'text-right pr-2' : 'px-2'}`}>
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </p>
                )}

                {msg.sender === 'ai' && msg.sources && msg.sources.length > 0 && !isLoading && (
                  <div className="px-2">
                    <p className="text-xs font-medium text-secondary  mb-2">Sources:</p>
                    <div className="flex flex-wrap gap-2">
                      {[...new Map(msg.sources.map(source => [sourceBadgeKey(source), source])).entries()].map(([key, source]) => {
                        const sourceTitle = typeof source === 'string' ? source : source.title;
                        const sourcePage = typeof source === 'string' ? undefined :
                          source.page ?? (source.page_index != null ? source.page_index + 1 : undefined);
                        const documentId = typeof source === 'string' ? undefined : source.document_id;
                        const sourceFile = files.find(f => documentId ? f.id === documentId : f.name === sourceTitle);
                        const displayText = sourcePage !== undefined ? `${sourceTitle} (p. ${sourcePage})` : sourceTitle;
                        return (
                          <button
                            type="button"
                            key={key}
                            onClick={() => typeof source !== 'string' && onSourceClick?.(source)}
                            disabled={!documentId || !onSourceClick}
                            className="flex items-center px-3 py-1.5 text-xs font-medium rounded-full bg-surface border border-default shadow-sm disabled:cursor-default disabled:opacity-100 enabled:hover:border-accent enabled:hover:text-accent"
                            title={displayText}
                            aria-label={documentId && onSourceClick ? `${displayText} — open ${sourcePage !== undefined ? 'citation' : 'document'}` : undefined}
                          >
                            {sourceFile && <FileIcon type={sourceFile.type} className="h-3.5 w-3.5 mr-1.5" />}
                            <span className="truncate">{displayText}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {msg.sender === 'ai' && msg.followUpSuggestions && msg.followUpSuggestions.length > 0 && !isLoading && (
                  <div className="flex flex-wrap gap-2 px-2">
                    {[...new Map(msg.followUpSuggestions.map(suggestion => [
                      JSON.stringify([suggestion.query, suggestion.displayText]), suggestion,
                    ])).entries()].map(([key, suggestion]) => (
                      <button
                        key={key}
                        onClick={() => handleSend(suggestion.query)}
                        className="button-ghost text-xs"
                      >
                        {suggestion.displayText}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <ChatInputArea
        input={input}
        onInputChange={setInput}
        onSend={() => handleSend()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
          }
        }}
        isLoading={isLoading}
        disabled={files.length === 0}
        placeholder={placeholderText}
        selectedModel={model}
        onModelChange={onModelChange}
        levelUpEnabled={levelUpEnabled}
        onToggleLevelUp={onToggleLevelUp}
        selectedFiles={files}
        textareaRef={textareaRef}
      />

      {practice && (
        <WorkspaceDialog label={`Choose a source for ${practice}`} onClose={() => setPractice(null)} dismissOnBackdrop>
          <div className="relative glass-card max-w-md w-full p-6">
            <h3 className="text-xl font-semibold text-primary mb-5">Choose a source for {practice === 'quiz' ? 'your quiz' : practice}</h3>
            <SourceChoices files={files} onChoose={file => startPractice(practice, file)} />
            <button className="button-ghost mt-4" onClick={() => setPractice(null)}>Cancel</button>
          </div>
        </WorkspaceDialog>
      )}

      {/* Summary Modal */}
      {isSummaryModalOpen && (
        <ChatSummaryDialog
          files={files}
          hasMessages={!isLoading && messages.some(message => message.sender === 'user')}
          view={summaryView}
          onViewChange={setSummaryView}
          onRequestSummary={handleRequestSummary}
          onClose={() => {
            setIsSummaryModalOpen(false);
            setSummaryView('options');
          }}
        />
      )}
    </div>
  );
};

function sourceBadgeKey(source: string | SourceReference): string {
  if (typeof source === 'string') return JSON.stringify(['title', source, null]);
  return JSON.stringify([
    source.document_id ? 'id' : 'title', source.document_id || source.title,
    source.page ?? source.page_index ?? source.page_label ?? null,
  ]);
}

export default CalmChatWindow;
