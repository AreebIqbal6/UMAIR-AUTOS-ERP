import React from 'react';

export const NotFoundView: React.FC<{
  onGoHome: () => void;
}> = ({ onGoHome }) => (
  <div className="cadra-card p-10 text-center max-w-md mx-auto my-12 space-y-4">
    <img
      src="/brand/umair-autos-mark-192.png"
      alt="Umair Autos"
      width={48}
      height={48}
      className="w-12 h-12 mx-auto rounded-xl object-contain"
    />
    <div className="text-[36px] font-semibold tracking-[-0.03em] text-[var(--text-primary)] tabular-nums leading-none">
      404
    </div>
    <h2 className="text-[17px] font-bold text-[var(--text-primary)]">
      Page Not Found
    </h2>
    <p className="text-[12.5px] text-[var(--text-muted)]">
      This screen does not exist. Return to your home screen to continue.
    </p>
    <div className="flex items-center justify-center pt-1">
      <button
        type="button"
        onClick={onGoHome}
        className="px-5 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer btn-press"
      >
        Back to Home
      </button>
    </div>
  </div>
);
