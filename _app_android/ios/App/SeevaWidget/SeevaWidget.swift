import WidgetKit
import SwiftUI

/* Widget "Il prossimo evento" di seeva (2026-11-27), piccolo e medio.
   I dati li scrive l'app (SeevaWidgetPlugin.swift, chiamato da
   ios-nativo.js sulla Home) nello spazio condiviso App Group
   "group.it.seeva.app"; qui si leggono soltanto. I testi (titolo del
   riquadro, data gia' scritta nella lingua dell'app) arrivano gia' pronti.
   Toccando il widget si apre l'app sull'evento (widgetURL -> appUrlOpen). */

private let seevaAppGroup = "group.it.seeva.app"
private let seevaStorageKey = "seeva.nextEvent"
private let seevaInk = Color(red: 0.42, green: 0.25, blue: 0.45)      // #6B3F73
private let seevaSoft = Color(red: 0.96, green: 0.94, blue: 0.97)

struct SeevaNextEvent {
    let header: String
    let title: String
    let when: String
    let location: String
    let empty: String
    let url: URL?
    let start: Double
}

private func seevaString(_ obj: [String: Any], _ key: String) -> String {
    return (obj[key] as? String) ?? ""
}

func seevaLoadNextEvent() -> SeevaNextEvent? {
    guard let defaults = UserDefaults(suiteName: seevaAppGroup),
          let data = defaults.data(forKey: seevaStorageKey),
          let raw = try? JSONSerialization.jsonObject(with: data, options: []),
          let obj = raw as? [String: Any] else {
        return nil
    }
    let start = (obj["start"] as? NSNumber)?.doubleValue ?? 0
    let urlText = seevaString(obj, "url")
    return SeevaNextEvent(
        header: seevaString(obj, "header"),
        title: seevaString(obj, "title"),
        when: seevaString(obj, "when"),
        location: seevaString(obj, "location"),
        empty: seevaString(obj, "empty"),
        url: urlText.isEmpty ? nil : URL(string: urlText),
        start: start
    )
}

struct SeevaEntry: TimelineEntry {
    let date: Date
    let event: SeevaNextEvent?
}

struct SeevaProvider: TimelineProvider {
    func placeholder(in context: Context) -> SeevaEntry {
        return SeevaEntry(date: Date(), event: SeevaNextEvent(header: "Il prossimo evento", title: "Cena da Marco", when: "Sab 12 dic, 20:30", location: "Asti", empty: "", url: nil, start: 0))
    }

    func getSnapshot(in context: Context, completion: @escaping (SeevaEntry) -> Void) {
        if context.isPreview {
            completion(placeholder(in: context))
            return
        }
        completion(SeevaEntry(date: Date(), event: seevaLoadNextEvent()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SeevaEntry>) -> Void) {
        let now = Date()
        var event = seevaLoadNextEvent()
        // Evento gia' passato da piu' di 6 ore: non lo si mostra piu'
        if let ev = event, ev.start > 0, ev.start / 1000 + 6 * 3600 < now.timeIntervalSince1970 {
            event = SeevaNextEvent(header: ev.header, title: "", when: "", location: "", empty: ev.empty, url: nil, start: 0)
        }
        let entry = SeevaEntry(date: now, event: event)
        let next = now.addingTimeInterval(30 * 60)
        completion(Timeline(entries: [entry], policy: .after(next)))
    }
}

struct SeevaWidgetView: View {
    let entry: SeevaEntry
    @Environment(\.widgetFamily) var family

    private var header: String {
        let h = entry.event?.header ?? ""
        return h.isEmpty ? "Il prossimo evento" : h
    }

    private var hasEvent: Bool {
        return !(entry.event?.title ?? "").isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(header.uppercased())
                .font(.system(size: 11, weight: .semibold))
                .foregroundColor(seevaInk.opacity(0.75))
                .lineLimit(1)
            if hasEvent {
                Text(entry.event?.title ?? "")
                    .font(.system(size: family == .systemSmall ? 16 : 18, weight: .bold))
                    .foregroundColor(Color.black)
                    .lineLimit(family == .systemSmall ? 3 : 2)
                Spacer(minLength: 2)
                if !(entry.event?.when ?? "").isEmpty {
                    Text(entry.event?.when ?? "")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(seevaInk)
                        .lineLimit(1)
                }
                if !(entry.event?.location ?? "").isEmpty {
                    Text(entry.event?.location ?? "")
                        .font(.system(size: 12))
                        .foregroundColor(Color.gray)
                        .lineLimit(family == .systemSmall ? 1 : 2)
                }
            } else {
                Spacer(minLength: 2)
                Text(emptyText)
                    .font(.system(size: 14, weight: .medium))
                    .foregroundColor(Color.gray)
                    .lineLimit(3)
                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(entry.event?.url ?? URL(string: "https://seeva.it/index.html"))
        .modifier(SeevaWidgetBackground())
    }

    private var emptyText: String {
        let e = entry.event?.empty ?? ""
        return e.isEmpty ? "Niente in programma. Apri seeva per organizzare." : e
    }
}

/* iOS 17+ vuole lo sfondo con containerBackground; prima bastava il padding. */
struct SeevaWidgetBackground: ViewModifier {
    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 17.0, *) {
            content.containerBackground(for: .widget) {
                seevaSoft
            }
        } else {
            content
                .padding(14)
                .background(seevaSoft)
        }
    }
}

struct SeevaNextEventWidget: Widget {
    let kind: String = "SeevaNextEvent"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: SeevaProvider()) { entry in
            SeevaWidgetView(entry: entry)
        }
        .configurationDisplayName("Il prossimo evento")
        .description("Il tuo prossimo evento su seeva.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct SeevaWidgetBundle: WidgetBundle {
    var body: some Widget {
        SeevaNextEventWidget()
    }
}
