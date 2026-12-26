import { useState, useEffect, useRef } from 'react';
import { sharedDeviceKey } from '../lib/studyStorage';
import { BookOpen, Sparkles, CheckCircle2, ArrowRight, ArrowLeft } from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import BrandLogo from './BrandLogo';

interface OnboardingProps {
  user: any;
  onComplete: () => void;
}

const steps = ['welcome', 'profile', 'preferences', 'complete'] as const;
const interestOptions = [
  'Programming', 'Mathematics', 'Science', 'History',
  'Literature', 'Business', 'Medicine', 'Law',
  'Design', 'Engineering', 'Languages', 'Other'
];

function draftKey(id?: string) {
  if (!id) return;
  try {
    const key = `acadira:onboarding:${encodeURIComponent(id)}`;
    if (localStorage.getItem(sharedDeviceKey(id)) !== 'true') return key;
    sessionStorage.removeItem(key);
  } catch {
    // Keep the form in memory when browser storage is restricted.
  }
}

function readDraft(key?: string) {
  try {
    return key ? JSON.parse(sessionStorage.getItem(key) ?? 'null') : null;
  } catch {
    return null;
  }
}

const text = (value: unknown) => typeof value === 'string' ? value.slice(0, 120) : '';

function OnboardingForm({ user, onComplete }: OnboardingProps) {
  const [key] = useState(() => draftKey(user.id));
  const [draft] = useState(() => readDraft(key));
  const saved = user.unsafeMetadata ?? {};
  const initial = draft ?? saved;
  const [currentStep, setCurrentStep] = useState<typeof steps[number]>(
    steps.includes(draft?.currentStep) && (draft.currentStep === 'profile' || text(draft.displayName).trim())
      ? draft.currentStep : 'welcome'
  );
  const [displayName, setDisplayName] = useState(text(draft?.displayName ?? user.fullName));
  const [studyGoal, setStudyGoal] = useState(text(initial.studyGoal));
  const [studyCourse, setStudyCourse] = useState(text(initial.studyCourse));
  const [examDate, setExamDate] = useState(() => {
    const date = text(initial.examDate);
    return /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date))
      && new Date(date).toISOString().startsWith(date) ? date : '';
  });
  const [interests, setInterests] = useState(() =>
    interestOptions.filter(topic => Array.isArray(initial.studyInterests) && initial.studyInterests.includes(topic))
  );
  const selectedInterests = new Set(interests);
  const [loading, setLoading] = useState(false);
  const progress = (steps.indexOf(currentStep) + 1) * 25;
  const [canResume, setCanResume] = useState(Boolean(key));
  const [error, setError] = useState('');
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (!key) return;
    try {
      sessionStorage.setItem(key, JSON.stringify({
        currentStep, displayName, studyInterests: interests, studyGoal, studyCourse, examDate,
      }));
    } catch {
      setCanResume(false);
    }
  }, [key, currentStep, displayName, interests, studyGoal, studyCourse, examDate]);

  const move = (direction: 1 | -1) => {
    setError('');
    setCurrentStep(steps[steps.indexOf(currentStep) + direction]);
  };

  const handleComplete = async () => {
    setLoading(true);
    setError('');
    
    try {
      const unsafeMetadata: Record<string, string | string[] | null> = {};
      if (interests.length || Array.isArray(saved.studyInterests)) unsafeMetadata.studyInterests = interests;
      for (const [field, value] of Object.entries({ studyGoal, studyCourse, examDate })) {
        if (value.trim() || saved[field]) unsafeMetadata[field] = value.trim() || null;
      }
      if (Object.keys(unsafeMetadata).length) {
        await user.updateMetadata({ unsafeMetadata });
        if (!active.current) return;
      }
      if (displayName) {
        const [firstName, ...rest] = displayName.trim().split(' ');
        const lastName = rest.join(' ');
        await user.update({
          firstName: firstName || user.firstName || '',
          lastName: lastName || user.lastName || '',
        });
      }

      if (key) {
        try {
          sessionStorage.removeItem(key);
        } catch {
          // A blocked tab store must not undo a successful profile save.
        }
      }
      if (active.current) onComplete();
    } catch {
      setError('We couldn’t save your profile. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const toggleInterest = (interest: string) => {
    if (interests.includes(interest)) {
      setInterests(interests.filter(i => i !== interest));
    } else {
      setInterests([...interests, interest]);
    }
  };

  const renderStep = () => {
    switch (currentStep) {
      case 'welcome':
        return (
          <div>
            <h1>
              Welcome to Acadira AI
            </h1>
            <p className="auth-intro">
              Set up your profile and study goals, or skip straight to your workspace.
            </p>

            <ul className="auth-benefits">
              <li><BookOpen size={20} aria-hidden="true" />Keep your documents in one place.</li>
              <li><Sparkles size={20} aria-hidden="true" />Ask questions about what you're reading.</li>
              <li><CheckCircle2 size={20} aria-hidden="true" />Build notes you can come back to.</li>
            </ul>
          </div>
        );

      case 'profile':
        return (
          <div>
            <h1>
              What should we call you?
            </h1>
            <p className="auth-intro">
              This is how you'll appear in the app
            </p>

            <div className="space-y-6">
              <div>
                <label htmlFor="display-name" className="auth-label">
                  Display Name
                </label>
                <input
                  type="text"
                  id="display-name"
                  maxLength={120}
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name"
                  className="auth-input"
                />
              </div>

              <div>
                <label htmlFor="profile-email" className="auth-label">
                  Email
                </label>
                <input
                  type="email"
                  id="profile-email"
                  value={user.primaryEmailAddress?.emailAddress || user.email || ''}
                  aria-describedby="profile-email-help"
                  disabled
                  className="auth-input"
                />
                <p id="profile-email-help" className="mt-2">
                  This email is linked to your sign-in account.
                </p>
              </div>
            </div>
          </div>
        );

      case 'preferences':
        return (
          <div>
            <h1>
              What are you studying?
            </h1>
            <p className="auth-intro">
              All fields and topics are optional. Save them to your profile at the end.
            </p>

            <div className="auth-study-plan">
              <label>Study goal
                <input className="auth-input" maxLength={120} placeholder="Explain how TCP handles packet loss"
                  value={studyGoal} onChange={e => setStudyGoal(e.target.value)} />
              </label>
              <label>Course
                <input className="auth-input" maxLength={120} placeholder="Computer networks"
                  value={studyCourse} onChange={e => setStudyCourse(e.target.value)} />
              </label>
              <label>Exam date
                <input className="auth-input" type="date" max="9999-12-31"
                  value={examDate} onChange={e => setExamDate(e.target.value)} />
              </label>
            </div>
            <p className="auth-label">Study interests</p>
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 md:grid-cols-3 gap-3" role="group" aria-label="Study interests">
              {interestOptions.map((interest) => (
                <button
                  key={interest}
                  onClick={() => toggleInterest(interest)}
                  aria-pressed={selectedInterests.has(interest)}
                  className="auth-interest"
                >
                  {selectedInterests.has(interest) && (
                    <CheckCircle2 className="w-4 h-4 inline mr-2" aria-hidden="true" />
                  )}
                  {interest}
                </button>
              ))}
            </div>

            <p className="mt-4">
              Selected: {interests.length} topics
            </p>
          </div>
        );

      case 'complete':
        return (
          <div>
            <CheckCircle2 className="auth-mark" size={36} aria-hidden="true" />
            <h1>
              Ready to save your profile?
            </h1>
            <p className="auth-intro">
              Welcome aboard, {displayName || 'Student'}! Start uploading your documents and ask questions.
            </p>

            <div>
              <h2 className="auth-subtitle">A good place to start</h2>
              <ul className="auth-tips">
                <li>Upload a PDF, Word document, or text file.</li>
                <li>Ask a specific question about your content.</li>
                <li>Highlight the sections you want to remember.</li>
              </ul>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="auth-shell">
      <header className="auth-toolbar">
        <div className="auth-brand"><BrandLogo /></div>
        <ThemeToggle />
      </header>
      <main className="auth-content">
        <section className="auth-panel auth-panel-wide" aria-label="Set up your account">
          <div className="auth-progress-label">
            Step {progress / 25} of 4
            <button className="auth-back" disabled={loading} onClick={onComplete}>Skip for now</button>
          </div>
          <div className="auth-progress" role="progressbar" aria-label="Account setup" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div style={{ width: `${progress}%` }} />
          </div>
          <div aria-live="polite">
            {renderStep()}
          </div>
          {error && <p role="alert" className="auth-error mt-6">{error}</p>}
          <p className="mt-4" role="status">
            {canResume ? 'You can resume setup in this tab.' : 'You can continue, but this tab can’t save a draft to resume later.'}
          </p>
        <div className="auth-step-actions">
          <button
            onClick={() => move(-1)}
            disabled={loading || currentStep === 'welcome'}
            className="auth-back"
          >
            <ArrowLeft size={18} aria-hidden="true" />
            Back
          </button>

          {currentStep === 'complete' ? (
            <button
              onClick={handleComplete}
              disabled={loading}
              className="auth-button auth-button-primary"
            >
              {loading ? 'Setting up...' : 'Get Started'}
            </button>
          ) : (
            <button
              onClick={() => move(1)}
              disabled={currentStep === 'profile' && !displayName.trim()}
              className="auth-button auth-button-primary"
            >
              Continue
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        </section>
      </main>
    </div>
  );
};

export default function Onboarding(props: OnboardingProps) {
  return <OnboardingForm key={props.user.id} {...props} />;
}
