import type { Metadata } from "next";
import "../legal.css";

export const metadata: Metadata = {
  title: "Privacy",
  description: "Information about data used by the Sunni Brothers Association website and Academy.",
};

export default function PrivacyPage() {
  return (
    <main className="legal-page">
      <div className="legal-page__inner">
        <p className="legal-page__eyebrow">Sunni Brothers Association</p>
        <h1>Privacy</h1>
        <p className="legal-page__intro">This page describes information used by the Sunni Brothers Association website, Academy and education centre.</p>

        <section aria-labelledby="privacy-accounts">
          <h2 id="privacy-accounts">Accounts and profiles</h2>
          <p>Student registration asks for a full name, email address and password. A new student account remains pending until an administrator approves it. Approved students can add profile details later. The application records account status changes and uses sign-in sessions to control access.</p>
        </section>

        <section aria-labelledby="privacy-learning">
          <h2 id="privacy-learning">Learning and administration</h2>
          <p>Academy and centre records include student profiles and stable student IDs, guardian details, academic years, grade and course enrollments, transfer history, classroom attendance, physical student and staff attendance, learning progress, fee plans and assignments, payments, concessions, reversals, receipts, salary and finance records, and in-app notifications. The application applies role and account-status checks to access and management actions.</p>
        </section>

        <section aria-labelledby="privacy-google">
          <h2 id="privacy-google">Google Meet</h2>
          <p>When an authorized teacher or administrator connects Google, the application requests OpenID, email and Meet-space creation scopes. During authorization, it receives an authorization code and token response, then uses the access token to obtain the verified Google account email. It stores the email, connection status, connection timestamps and an encrypted refresh token on the server. Access tokens may be cached briefly in server memory. The application uses this authorization to create Meet spaces and, when requested, end an active conference. Class records store the resulting Meet link and Google space identifier. Google connection is optional for classes that use a manually supplied Meet link. Automatic Meet creation may be unavailable while Production Google authorization is being completed.</p>
        </section>

        <section aria-labelledby="privacy-video">
          <h2 id="privacy-video">Video services</h2>
          <p>Some live classes and recordings use YouTube videos, and some classes link to Google Meet. Playing a YouTube video or opening a Meet link connects your browser to that service, which operates under its own terms and privacy practices.</p>
        </section>

        <section aria-labelledby="privacy-analytics">
          <h2 id="privacy-analytics">Analytics and browser storage</h2>
          <p>The site records page views and selected interactions, with page path, browser-generated visitor and session identifiers, device category and, when present, referral or campaign information. The visitor identifier is kept in browser local storage and the analytics session identifier in session storage. The admin workspace also uses session storage for recently opened destinations. Sign-in and Google connection flows use cookies. Analytics does not replace the Academy’s access checks.</p>
        </section>

        <section aria-labelledby="privacy-contact">
          <h2 id="privacy-contact">Questions</h2>
          <p>For questions about information you entered on this site, email <a href="mailto:hello@sunnibrothers.com">hello@sunnibrothers.com</a>.</p>
        </section>
      </div>
    </main>
  );
}
