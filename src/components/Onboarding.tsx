import { useState, useEffect } from 'react';
import { BookOpen, Sparkles, CheckCircle2, ArrowRight, ArrowLeft } from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import BrandLogo from './BrandLogo';

interface OnboardingProps {
  user: any;
  onComplete: () => void;
}

type OnboardingStep = 'welcome' | 'profile' | 'preferences' | 'complete';

const Onboarding = ({ user, onComplete }: OnboardingProps) => {
  const [currentStep, setCurrentStep] = useState<OnboardingStep>('welcome');
  const [displayName, setDisplayName] = useState(user.fullName || '');
  const [interests, setInterests] = useState<string[]>([]);
  const selectedInterests = new Set(interests);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(25);
  const [error, setError] = useState('');

  const interestOptions = [
    'Programming', 'Mathematics', 'Science', 'History',
    'Literature', 'Business', 'Medicine', 'Law',
    'Design', 'Engineering', 'Languages', 'Other'
  ];

  useEffect(() => {
    const stepProgress = {
      'welcome': 25,
      'profile': 50,
      'preferences': 75,
      'complete': 100
    };
    setProgress(stepProgress[currentStep]);
  }, [currentStep]);

  const handleNext = () => {
    const stepOrder: OnboardingStep[] = ['welcome', 'profile', 'preferences', 'complete'];
    const currentIndex = stepOrder.indexOf(currentStep);
    if (currentIndex < stepOrder.length - 1) {
      setCurrentStep(stepOrder[currentIndex + 1]);
    }
  };

  const handleBack = () => {
    const stepOrder: OnboardingStep[] = ['welcome', 'profile', 'preferences', 'complete'];
    const currentIndex = stepOrder.indexOf(currentStep);
    if (currentIndex > 0) {
      setCurrentStep(stepOrder[currentIndex - 1]);
    }
  };

  const handleComplete = async () => {
    setLoading(true);
    setError('');
    
    try {
      if (interests.length) {
        await user.updateMetadata({ unsafeMetadata: { studyInterests: interests } });
      }
      if (displayName) {
        const [firstName, ...rest] = displayName.trim().split(' ');
        const lastName = rest.join(' ');
        await user.update({
          firstName: firstName || user.firstName || '',
          lastName: lastName || user.lastName || '',
        });
      }

      onComplete();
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
              A calmer place to understand your study materials. Let's set up your profile and choose your interests.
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
              Choose topics to save to your profile. You can leave this blank.
            </p>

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
          <div className="auth-progress-label">Step {progress / 25} of 4</div>
          <div className="auth-progress" role="progressbar" aria-label="Account setup" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div style={{ width: `${progress}%` }} />
          </div>
          <div aria-live="polite">
            {renderStep()}
          </div>
          {error && <p role="alert" className="auth-error mt-6">{error}</p>}
        <div className="auth-step-actions">
          <button
            onClick={handleBack}
            disabled={currentStep === 'welcome'}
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
              onClick={handleNext}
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

export default Onboarding;
