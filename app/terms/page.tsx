import type { Metadata } from "next";
import Link from "next/link";
import "../legal.css";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "How the Sunni Brothers Association website and Academy access currently works.",
};

export default function TermsPage() {
  return (
    <main className="legal-page">
      <div className="legal-page__inner">
        <p className="legal-page__eyebrow">Sunni Brothers Association</p>
        <h1>Terms of use</h1>
        <p className="legal-page__intro">This page explains how access to the website and Academy currently works.</p>

        <section aria-labelledby="terms-access">
          <h2 id="terms-access">Academy access</h2>
          <p>Student registration creates an account pending administrator approval. Approval activates that same account. Access to courses and classrooms depends on account status, enrollment and the account&apos;s role. Teachers and administrators have separate management tools.</p>
        </section>

        <section aria-labelledby="terms-classes">
          <h2 id="terms-classes">Classes and external services</h2>
          <p>Classes may use YouTube or Google Meet. Availability of a class and its external meeting or video depends on the class state and the relevant service. A teacher&apos;s Google account connection is used for Google Meet class creation.</p>
        </section>

        <section aria-labelledby="terms-information">
          <h2 id="terms-information">Information on this site</h2>
          <p>The website provides community and education information. Academy records include enrollment, attendance and learning activity. See the <Link href="/privacy">privacy page</Link> for a description of information used by these features.</p>
        </section>

        <section aria-labelledby="terms-contact">
          <h2 id="terms-contact">Questions</h2>
          <p>Email <a href="mailto:hello@sunnibrothers.com">hello@sunnibrothers.com</a> with questions about using the website or Academy.</p>
        </section>
      </div>
    </main>
  );
}
