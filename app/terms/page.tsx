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
        <p className="legal-page__intro">These terms describe expected use of the Sunni Brothers Association website, Academy and education centre tools.</p>

        <section aria-labelledby="terms-access">
          <h2 id="terms-access">Academy access</h2>
          <p>Student registration creates an account pending administrator approval. Approval activates that same account. Access to courses and classrooms depends on account status, enrollment and the account&apos;s role. Teachers and administrators have separate management tools.</p>
        </section>

        <section aria-labelledby="terms-security">
          <h2 id="terms-security">Account security</h2>
          <p>Use your own account, keep your sign-in details private, and tell the Association if you believe someone else has accessed your account. Do not use another person&apos;s account or try to access records or tools outside your assigned role.</p>
        </section>

        <section aria-labelledby="terms-classes">
          <h2 id="terms-classes">Classes and external services</h2>
          <p>Classes may use YouTube or Google Meet. Join only classes you are authorized to attend. Treat teachers and other students respectfully; do not disrupt a class, share its private meeting link outside its intended participants, or submit abusive or unrelated questions. Teachers should share only meeting and video links they are authorized to use. A Google account connection may be used for automatic Meet creation where that feature is available; teachers can also provide a manual Meet link.</p>
        </section>

        <section aria-labelledby="terms-use">
          <h2 id="terms-use">Acceptable use</h2>
          <p>Provide accurate information when registering or updating education records. Do not attempt to interfere with the website, misuse exports or other people&apos;s information, or submit material you do not have permission to share.</p>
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
