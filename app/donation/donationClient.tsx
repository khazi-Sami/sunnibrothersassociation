import Image from "next/image";

const causes = [
  { title: "Sponsor Student Education", description: "Support tuition, study materials, and uniform needs." },
  { title: "Sponsor Quran Class", description: "Support teachers and classroom needs for children’s education." },
  { title: "Donate Food Packs", description: "Support food packs for families in need." },
  { title: "Winter Blankets", description: "Support warm blankets for vulnerable families." },
  { title: "General Welfare Fund", description: "Support community welfare and emergency aid." },
  { title: "Zakat-al-Mal", description: "Learn about supporting eligible beneficiaries through Zakat." },
];

export default function DonationClient() {
  return (
    <main className="interior-page">
      <div className="interior-shell">
        <header className="interior-intro">
          <p className="interior-eyebrow">Support our work</p>
          <h1>Give with purpose</h1>
          <p>Explore the community and education causes supported by Sunni Brothers Association.</p>
        </header>
        <section className="interior-feature donation-hero-grid" aria-labelledby="donation-availability">
          <div className="interior-feature__copy donation-hero-copy">
            <h2 id="donation-availability">Online donations will be available soon.</h2>
            <p>Our online donation service is currently unavailable. You can still learn about the causes below.</p>
          </div>
          <div className="interior-feature__image donation-hero-media">
            <Image src="/green-dome-minaret.jpg" alt="Green dome and minaret" fill sizes="(max-width: 760px) 100vw, 40vw" style={{ objectFit: "cover" }} />
          </div>
        </section>
        <section className="interior-panel" aria-labelledby="donation-causes">
          <h2 id="donation-causes">Our causes</h2>
          <div className="donation-causes-grid">
            {causes.map((cause) => <article className="donation-cause-card" key={cause.title}><h3>{cause.title}</h3><p>{cause.description}</p></article>)}
          </div>
        </section>
      </div>
    </main>
  );
}
