import { useState } from "react";
import type { Copy } from "./messages.ts";

function Slot({ children }: { children: string }) {
  return <span className="legal-slot">{children}</span>;
}

export function LegalPage({
  page,
  homeHref,
  onHome,
  text,
  onDeleteAll,
}: {
  page: "impressum" | "datenschutz";
  homeHref: string;
  onHome: (event: { preventDefault: () => void }) => void;
  text: Copy;
  onDeleteAll: () => boolean;
}) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <p>
        <a href={homeHref} onClick={onHome} className="text-sm font-medium text-steel underline-offset-4 hover:underline">
          {text.title}
        </a>
      </p>
      {page === "impressum" ? <Impressum /> : <Datenschutz text={text} onDeleteAll={onDeleteAll} />}
    </main>
  );
}

function Impressum() {
  return (
    <article id="impressum" className="mt-6">
      <h1 className="font-display text-4xl font-semibold tracking-tight">Impressum</h1>
      <p className="mt-3 text-lg text-muted">Legal notice</p>
      <div lang="de" className="mt-8 flex flex-col gap-4 text-base leading-relaxed text-muted">
        <p className="panel rounded-xl px-4 py-4 text-fg">
          Platzhalter. Die markierten Felder sind keine echten Angaben. Es sind keine Namen, Adressen oder
          Kontaktdaten erfunden. Die betreibende Person setzt hier die eigenen Angaben ein.
        </p>
        <p>
          Anbieter: <Slot>[Name einsetzen]</Slot>
        </p>
        <p>
          Anschrift: <Slot>[Straße und Hausnummer einsetzen]</Slot>
        </p>
        <p>
          <Slot>[Postleitzahl und Ort einsetzen]</Slot>
        </p>
        <p>
          <Slot>[Land einsetzen]</Slot>
        </p>
        <p>
          E-Mail: <Slot>[E-Mail-Adresse einsetzen]</Slot>
        </p>
        <p>
          Telefon: <Slot>[Telefonnummer einsetzen]</Slot>
        </p>
        <p>
          Weitere Angaben, nur falls vorhanden (Registereintrag, Umsatzsteuer-ID, vertretungsberechtigte Person):{" "}
          <Slot>[falls vorhanden einsetzen]</Slot>
        </p>
        <p>Diese Seite ist ein inoffizielles Werkzeug. Nicht von Sony.</p>
      </div>
      <div lang="en" className="mt-10 flex flex-col gap-4 border-t border-line pt-8 text-base leading-relaxed text-muted">
        <p className="text-fg">
          Placeholders. The marked fields are not real details. No name, address, or contact was invented. The operator
          replaces them with their own details.
        </p>
        <p>
          Provider: <Slot>[insert name]</Slot>
        </p>
        <p>
          Address: <Slot>[insert street and house number]</Slot>
        </p>
        <p>
          <Slot>[insert postal code and city]</Slot>
        </p>
        <p>
          <Slot>[insert country]</Slot>
        </p>
        <p>
          Email: <Slot>[insert email address]</Slot>
        </p>
        <p>
          Phone: <Slot>[insert phone number]</Slot>
        </p>
        <p>
          Further details, only if they exist (register, VAT id, person authorized to represent):{" "}
          <Slot>[insert if applicable]</Slot>
        </p>
        <p>This site is an unofficial tool. Not Sony.</p>
      </div>
    </article>
  );
}

function Datenschutz({ text, onDeleteAll }: { text: Copy; onDeleteAll: () => boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState("");

  function confirmDelete() {
    const ok = onDeleteAll();
    setConfirming(false);
    setNotice(ok ? text.deleted : text.deleteFailed);
  }

  const h2 = "mt-2 text-2xl font-semibold tracking-tight text-fg";
  const mono = "text-fg";

  return (
    <article id="datenschutz" className="mt-6">
      <h1 className="font-display text-4xl font-semibold tracking-tight">Datenschutz</h1>
      <p className="mt-3 text-lg text-muted">Privacy</p>
      <div lang="de" className="mt-8 flex flex-col gap-4 text-base leading-relaxed text-muted">
        <p>
          Diese Seite ist die Retro-Fotobox, eine statische Website. Die Dateien liegen bei GitHub Pages. Ein eigenes
          Backend gibt es nicht.
        </p>
        <h2 className={h2}>Keine Konten, keine Cookies, kein Tracking</h2>
        <p>Diese Seite setzt keine Cookies. Es gibt keine Statistik, kein Werbenetzwerk und kein Tracking.</p>
        <p>
          Es gibt keine Anmeldung und kein Konto. Es werden keine personenbezogenen Daten an dieses Projekt, an Sony
          oder an Dritte hochgeladen oder gesendet. Bilder werden nur im Browser gelesen und bearbeitet und nie
          hochgeladen. Auch der Download des fertigen PNG entsteht im Browser.
        </p>
        <h2 className={h2}>Bilder und EXIF</h2>
        <p>
          Ein geladenes Bild wird im Browser dekodiert und auf eine Zeichenfläche (Canvas) gezeichnet. Dabei wird die
          EXIF-Ausrichtung angewendet, und EXIF-Daten wie Aufnahmedatum, Kameramodell oder GPS-Position werden
          entfernt, weil nur die Bildpunkte weiterverarbeitet werden. Bilder werden nicht gespeichert: Weder im
          Browser-Speicher noch anderswo bleibt ein Bild nach dem Schließen oder Neuladen der Seite erhalten.
        </p>
        <h2 className={h2}>Kamera</h2>
        <p>
          Die Kamera wird nur gestartet, wenn du auf „Kamera starten“ klickst. Der Browser fragt dann nach der
          Erlaubnis. Das Kamerabild wird nur lokal angezeigt und bearbeitet und nicht aufgezeichnet, gespeichert oder
          übertragen. „Kamera stoppen“, das Verstecken des Tabs, das Verlassen der Seite und das Schließen des
          Werkzeugs beenden alle Kameraspuren.
        </p>
        <h2 className={h2}>Was im Browser bleibt</h2>
        <p>
          Ein Sitzungsspeicher (<span className={mono}>sessionStorage</span>) wird nicht verwendet.
        </p>
        <p>
          Nur Einstellungen (Exportgröße, Vergleich) und eigene Presets (höchstens 30, nur Effekt-Einstellungen, nie
          Bilder) liegen im <span className={mono}>localStorage</span> unter{" "}
          <span className={mono}>consolecheat-fotobox-v1</span>. Alles bleibt in diesem Browser. Eine unlesbare Fassung
          oder eine andere Version fällt auf die Standardwerte zurück und bringt die Seite nicht zum Absturz.
        </p>
        <p>
          Sprache und Erscheinungsbild liegen, wie bei den anderen consolecheat-Werkzeugen auf diesem Host, im{" "}
          <span className={mono}>localStorage</span> unter <span className={mono}>consolecheat-lang</span> und{" "}
          <span className={mono}>consolecheat-theme</span>. Weitere Schlüssel schreibt diese Seite nicht.
        </p>
        <h2 className={h2}>Löschen</h2>
        <p>
          Der Knopf unten entfernt nach einer zweiten Bestätigung nur den Schlüssel{" "}
          <span className={mono}>consolecheat-fotobox-v1</span>. Sprache und Erscheinungsbild bleiben, ebenso die Daten
          der anderen consolecheat-Werkzeuge. Dieselben Daten lassen sich auch in den Einstellungen des Browsers für
          diese Website löschen.
        </p>
        <h2 className={h2}>Schriften</h2>
        <p>
          Die Schriften Outfit und Source Sans 3 liegen auf demselben Host wie diese Seite. Beim Laden geht keine
          Anfrage an Google oder an einen anderen Dritten.
        </p>
        <h2 className={h2}>Hosting</h2>
        <p>
          GitHub liefert die Dateien über GitHub Pages aus. GitHub kann als Host Verbindungsdaten verarbeiten,
          insbesondere die IP-Adresse, den Zeitpunkt und die aufgerufene Adresse. Dieses Projekt betreibt keinen
          eigenen Server und erhält diese Protokolle nicht.{" "}
          <a
            href="https://docs.github.com/en/site-policy/privacy-policies/github-privacy-statement"
            className="text-steel underline-offset-4 hover:underline"
          >
            Datenschutzerklärung von GitHub
          </a>
          .
        </p>
        <p>
          Rechtsgrundlage für diese Verbindungsdaten ist Art. 6 Abs. 1 lit. f DSGVO. Das berechtigte Interesse ist der
          technische Betrieb und die Absicherung des Hostings. Verarbeitet werden sie vom Host, nicht von diesem
          Projekt. Bilder und gespeicherte Einstellungen bleiben lokal, verlassen den Browser nicht und werden von
          diesem Projekt nicht verarbeitet.
        </p>
        <h2 className={h2}>Ihre Rechte</h2>
        <p>
          Sie haben das Recht auf Auskunft, Berichtigung, Löschung und Einschränkung der Verarbeitung, das Recht auf
          Widerspruch sowie das Recht auf Beschwerde bei einer Aufsichtsbehörde. Solange im Impressum nur Platzhalter
          stehen, ist hier keine verantwortliche Stelle benannt. Anfragen zu den Hosting-Protokollen gehen an den Host.
          Eine Beschwerde richtet sich an die zuständige Aufsichtsbehörde.
        </p>
        <h2 className={h2}>Verantwortliche Stelle</h2>
        <p>
          Name und Anschrift stehen im Impressum. Solange dort nur Platzhalter stehen, sind hier absichtlich keine
          echten Kontaktdaten eingetragen.
        </p>
      </div>
      <div lang="en" className="mt-10 flex flex-col gap-4 border-t border-line pt-8 text-base leading-relaxed text-muted">
        <p>This page is the retro photo booth, a static website. The files are hosted on GitHub Pages. There is no separate backend.</p>
        <h2 className={h2}>No accounts, no cookies, no tracking</h2>
        <p>This site does not set cookies. There is no analytics, no ad network, and no tracking.</p>
        <p>
          There is no sign-in and no account. No personal data is uploaded or sent to this project, to Sony, or to
          anyone else. Images are only read and edited in the browser and never uploaded. The finished PNG download is
          created in the browser too.
        </p>
        <h2 className={h2}>Images and EXIF</h2>
        <p>
          A loaded image is decoded in the browser and drawn onto a canvas. This applies the EXIF orientation, and EXIF
          data such as the capture date, camera model or GPS position is removed, because only the pixels are processed
          further. Images are not stored: no image remains in browser storage or anywhere else after the page is closed
          or reloaded.
        </p>
        <h2 className={h2}>Camera</h2>
        <p>
          The camera only starts when you click “Start camera”. The browser then asks for permission. The camera image
          is only shown and edited locally and is not recorded, stored or transmitted. “Stop camera”, hiding the tab,
          leaving the page and closing the tool end all camera tracks.
        </p>
        <h2 className={h2}>What stays in the browser</h2>
        <p>
          <span className={mono}>sessionStorage</span> is not used.
        </p>
        <p>
          Only settings (export size, compare) and your own presets (at most 30, effect settings only, never images)
          use the <span className={mono}>localStorage</span> key <span className={mono}>consolecheat-fotobox-v1</span>.
          Everything stays in this browser. An unreadable value or another version falls back to the defaults and does
          not crash the page.
        </p>
        <p>
          Language and appearance use the <span className={mono}>localStorage</span> keys{" "}
          <span className={mono}>consolecheat-lang</span> and <span className={mono}>consolecheat-theme</span>, like the
          other consolecheat tools on this host. This page writes no other keys.
        </p>
        <h2 className={h2}>Deleting</h2>
        <p>
          After a second confirmation, the button below removes only the key{" "}
          <span className={mono}>consolecheat-fotobox-v1</span>. Language and appearance stay, and so does the data of
          the other consolecheat tools. You can also delete this data in your browser settings for this site.
        </p>
        <h2 className={h2}>Fonts</h2>
        <p>The fonts Outfit and Source Sans 3 are hosted with this page. Loading it sends no request to Google or anyone else.</p>
        <h2 className={h2}>Hosting</h2>
        <p>
          GitHub serves the files through GitHub Pages. As the host, GitHub may process connection data, in particular
          the IP address, the time and the requested address. This project runs no server of its own and does not get
          these logs.{" "}
          <a
            href="https://docs.github.com/en/site-policy/privacy-policies/github-privacy-statement"
            className="text-steel underline-offset-4 hover:underline"
          >
            GitHub Privacy Statement
          </a>
          .
        </p>
        <p>
          The legal basis for this connection data is Article 6 (1) (f) GDPR. The legitimate interest is operating and
          securing the hosting. The host processes it, not this project. Images and saved settings stay local,
          never leave the browser, and are not processed by this project.
        </p>
        <h2 className={h2}>Your rights</h2>
        <p>
          You have the right of access, rectification, erasure, and restriction of processing, the right to object, and
          the right to lodge a complaint with a supervisory authority. While the Impressum only has placeholders, no
          controller is named here. Requests about the hosting logs go to the host. A complaint goes to the competent
          supervisory authority.
        </p>
        <h2 className={h2}>Who is responsible</h2>
        <p>
          The name and address belong in the Impressum. While that page only has placeholders, no real contact details
          are published here on purpose.
        </p>
      </div>
      <div className="mt-8 flex flex-col gap-3 border-t border-line pt-8">
        {confirming ? (
          <div role="alertdialog" aria-labelledby="delete-ask" className="panel flex flex-col gap-3 rounded-xl px-4 py-4">
            <p id="delete-ask" className="text-base leading-relaxed text-fg">
              {text.deleteAsk}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-bad" onClick={confirmDelete}>
                {text.deleteYes}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>
                {text.deleteNo}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-bad self-start" onClick={() => setConfirming(true)}>
            {text.deleteAll}
          </button>
        )}
        {notice ? <p className="text-sm text-fg">{notice}</p> : null}
      </div>
    </article>
  );
}
