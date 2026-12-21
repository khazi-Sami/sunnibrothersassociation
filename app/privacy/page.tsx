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
        <p className="legal-page__intro">This page describes the information involved when you use the website and Academy.</p>

        <section aria-labelledby="privacy-accounts">
          <h2 id="privacy-accounts">Accounts and profiles</h2>
          <p>Student registration asks for a name, email address and password. New student accounts await administrator approval. Approved students can add profile details later, including guardian information. The application also records account status changes.</p>
        </section>

        <section aria-labelledby="privacy-learning">
          <h2 id="privacy-learning">Learning and administration</h2>
          <p>Academy features use course and grade assignments, enrollment history, class attendance, learning progress and in-app notifications. Centre management also uses physical attendance, fee assignments, receipts and financial records. Access to these features depends on the account role and status.</p>
        </section>

        <section aria-labelledby="privacy-services">
          <h2 id="privacy-services">Other services</h2>
          <p>Some classes use YouTube video or Google Meet. Opening or playing those classes involves the relevant service. Teachers can choose to connect a Google account for Meet class creation.</p>
        </section>

        <section aria-labelledby="privacy-contact">
          <h2 id="privacy-contact">Questions</h2>
          <p>For questions about information you entered on this site, email <a href="mailto:hello@sunnibrothers.com">hello@sunnibrothers.com</a>.</p>
        </section>
      </div>
    </main>
  );
}
