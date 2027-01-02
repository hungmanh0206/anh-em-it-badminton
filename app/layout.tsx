import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./overrides.css";
import "./member-actions.css";
import "./responsive-overlays.css";
import "./welcome-banner.css";
import "./club-design-system.css";
import "./schedule-library.css";
import "./mobile-ranking.css";
import "./checkin-polish.css";
import "./ranking-podium.css";
import "./tablet-header.css";
import "./home-hero.css";
import "./rules-page.css";
import "./result-entry-responsive.css";
import "./flow-responsive.css";
import "./mobile-landscape.css";
import "./draw-wheel-polish.css";
import "./profile-popover-spacing.css";
import "./member-role.css";
import "./brand-logo.css";
import "./app-icons.css";
import "./attendance-mark-classic.css";
import "./ranking-table-fix.css";
import "./ranking-spacing-16.css";
import "./elo-ranking.css";
import "./checkin-modal-clean.css";
import "./ranking-medal-icons.css";
import "./ranking-single-card.css";
import "./ranking-table-header.css";
import "./history-polish.css";
import "./elo-guide.css";
import "./modal-close.css";
import "./photos.css";
import "./page-hero.css";
import "./motion.css";
import "./touch-inputs.css";
import "./member-profile.css";
import "./champion-celebration.css";
import "./topbar.css";
import "./dark-generated.css";
import "./glass.css";
import "./glass-select.css";
import "./draw-wheel.css";
import "./workflow-stepper.css";
import "./liquid-motion.css";
import "./hall-of-fame.css";
import "./champion-card.css";
import "./match-modal.css";
import "./ranking-mobile-table.css";
import "./member-cards.css";
import "./modal-desktop.css";
import "./ranking-pages.css";
import "./rules-cards.css";
import "./photo-upload-preview.css";
import "./photo-fullscreen.css";
import "./dark-theme.css";
import "./button-states.css";
import "./stats.css";
import "./form-profile.css";
import "./draw-board.css";
import "./session-calendar.css";
import "./session-recap.css";
import "./ask-club.css";
import "./predictions.css";
import "./week-card.css";
import "./badges.css";
import "./login.css";
import "./club-news.css";
import "./footer.css";
import "./member-form.css";
import "./fields.css";
import "./switches.css";
import "./levels.css";
import "./zalo.css";
import "./checkin-levels.css";
import "./venue.css";
import "./session-results.css";
import "./tools-head.css";
import "./rank-moves.css";
import "./rank-badges.css";
import "./session-change.css";
import "./concentric.css";
import "./squircle-generated.css";

// Lets the fixed bars reach the screen edges; they pad themselves for the notch and home indicator.
export const viewport: Viewport = { viewportFit: "cover" };

export const metadata: Metadata = {
  title: "Anh Em IT — Quản lý CLB Cầu lông",
  description: "Quản lý buổi chơi, lịch đấu và bảng xếp hạng CLB Anh Em IT.",
  manifest: "/site.webmanifest?v=club-glass-logo-v3",
  icons: {
    icon: [
      { url: "/favicon.ico?v=club-glass-logo-v3", sizes: "any" },
      { url: "/icon-32.png?v=club-glass-logo-v3", sizes: "32x32", type: "image/png" },
      { url: "/icon-192.png?v=club-glass-logo-v3", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/favicon.ico?v=club-glass-logo-v3",
    apple: [
      { url: "/apple-touch-icon.png?v=club-glass-logo-v3", sizes: "180x180", type: "image/png" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        {/* Before the first paint, so a dark choice never flashes white. */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem("aemit-theme")==="dark")document.documentElement.dataset.theme="dark"}catch{}` }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}




