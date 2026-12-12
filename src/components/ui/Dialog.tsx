import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

// Open dialogs, newest last. Escape closes only the newest one, so a dialog
// opened over another (a photo editor over the item form) never closes both.
const openDialogs: object[] = [];

interface DialogProps {
    isOpen: boolean;
    onClose: () => void;
    title?: string;
    children: React.ReactNode;
    size?: 'sm' | 'md' | 'lg' | 'xl' | 'full' | 'wide';
    showCloseButton?: boolean;
    closeOnOverlayClick?: boolean;
    headerContent?: React.ReactNode;
    footer?: React.ReactNode;
}

export const Dialog = ({
                           isOpen,
                           onClose,
                           title,
                           children,
                           size = 'md',
                           showCloseButton = true,
                           closeOnOverlayClick = true,
                           headerContent,
                           footer,
}: DialogProps) => {
    const dialogRef = useRef<HTMLDivElement>(null);
    const tokenRef = useRef<object>({});

    useEffect(() => {
        if (!isOpen) return undefined;
        const token = tokenRef.current;
        openDialogs.push(token);
        return () => {
            const index = openDialogs.lastIndexOf(token);
            if (index >= 0) openDialogs.splice(index, 1);
        };
    }, [isOpen]);

    // Close on Escape key
    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && isOpen && openDialogs[openDialogs.length - 1] === tokenRef.current) {
                onClose?.();
            }
        };
        document.addEventListener('keydown', handleEscape);
        return () => document.removeEventListener('keydown', handleEscape);
    }, [isOpen, onClose]);

    // Keep body scroll locked while one or more dialogs are open.
    useEffect(() => {
        if (!isOpen) return undefined;

        const body = document.body;
        const currentCount = Number(body.dataset.dialogOpenCount || '0');
        body.dataset.dialogOpenCount = String(currentCount + 1);

        if (currentCount === 0) {
            body.style.overflow = 'hidden';
        }

        return () => {
            const nextCount = Math.max(Number(body.dataset.dialogOpenCount || '1') - 1, 0);

            if (nextCount === 0) {
                delete body.dataset.dialogOpenCount;
                body.style.overflow = 'unset';
                return;
            }

            body.dataset.dialogOpenCount = String(nextCount);
        };
    }, [isOpen]);

    if (!isOpen) return null;

    const sizeClasses = {
        sm: 'max-w-sm',
        md: 'max-w-md',
        lg: 'max-w-lg',
        xl: 'max-w-2xl',
        full: 'max-w-4xl',
        wide: 'max-w-6xl',
    };

    const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (closeOnOverlayClick && e.target === e.currentTarget) {
            onClose();
        }
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[999] flex items-end justify-center overflow-y-auto bg-black/50 backdrop-blur-sm md:items-center md:p-4"
            onClick={handleOverlayClick}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label={typeof title === 'string' ? title : undefined}
                onClick={(e) => e.stopPropagation()}
                className={`relative flex max-h-[100dvh] w-full flex-col bg-white shadow-2xl md:max-h-[90vh] ${sizeClasses[size]} rounded-t-3xl md:rounded-3xl`}
            >
                {(title || headerContent || showCloseButton) && (
                    <div className="flex items-center gap-3 border-b border-secondary-200/70 px-4 py-3 md:px-5">
                        {title && <h2 className="min-w-0 flex-1 truncate font-serif text-xl text-ink">{title}</h2>}
                        {headerContent ? <div className="min-w-0 flex-1">{headerContent}</div> : null}
                        {showCloseButton && (
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-xl p-2 text-secondary-400 hover:bg-secondary-100"
                                aria-label="Close dialog"
                            >
                                <X size={20} />
                            </button>
                        )}
                    </div>
                )}

                <div className="flex-1 overflow-y-auto px-4 py-4 md:px-5 md:py-5">{children}</div>

                {footer && (
                    <div className="flex justify-end gap-2 border-t border-secondary-200/70 bg-white/95 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] backdrop-blur md:pb-4">{footer}</div>
                )}

                {!footer && (
                    <div className="h-[env(safe-area-inset-bottom)] shrink-0 bg-transparent md:hidden" />
                )}
            </div>
        </div>,
        document.body
    );
};
