import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface WorkspaceDialogProps {
  label: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  dismissOnBackdrop?: boolean;
}

export default function WorkspaceDialog({ label, onClose, children, className = '', dismissOnBackdrop = false }: WorkspaceDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current!;
    const previousFocus = document.activeElement as HTMLElement | null;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('button:not([tabindex="-1"]), input, select, textarea')?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  return createPortal(
    <dialog ref={ref} aria-label={label}
      onCancel={event => { event.preventDefault(); onClose(); }}
      className={`workspace-dialog fixed inset-0 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 p-4 text-inherit backdrop:bg-transparent ${className}`}>
      {dismissOnBackdrop && <button type="button" tabIndex={-1} aria-label={`Dismiss ${label.toLowerCase()}`}
        className="absolute inset-0 cursor-default" onClick={onClose} />}
      {children}
    </dialog>,
    document.body,
  );
}
