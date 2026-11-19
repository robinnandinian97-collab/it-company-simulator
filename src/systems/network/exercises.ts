import { createDevice, emptyTopology, type Device, type DeviceType, type HostCfg, type Topology } from './model';
import type { Goal } from './sim';
import type { Difficulty } from '@/types/domain';

/**
 * Laborübungen und Kundenprojekte. Jede Aufgabe liefert eine Ausgangstopologie
 * (oft mit eingebauten Fehlern), prüfbare Ziele und drei Hilfestufen.
 */
export interface LabTask {
  id: string;
  title: string;
  difficulty: Difficulty;
  intro: string;
  goals: Goal[];
  hints: [string, string, string];
  learn: { topic: string; text: string };
  xp: number;
  build: () => Topology;
}

/** Kleiner Baukasten für Ausgangstopologien */
class Builder {
  readonly topo = emptyTopology();
  add(type: DeviceType, name: string, x: number, y: number, host?: Partial<HostCfg>, extra?: Partial<Device>): Device {
    const d = createDevice(this.topo, type, x, y, name);
    if (host && d.host) Object.assign(d.host, host);
    if (extra) Object.assign(d, extra);
    d.locked = true;
    return d;
  }
  link(a: Device, ap: string, b: Device, bp: string, kind: 'cable' | 'wifi' = 'cable'): void {
    this.topo.links.push({ id: `l${this.topo.nextId++}`, a: { dev: a.id, port: ap }, b: { dev: b.id, port: bp }, kind });
  }
}

const st = (ip: string, gateway = '', dns = '', mask = '255.255.255.0'): Partial<HostCfg> => ({ dhcp: false, ip, mask, gateway, dns });

export const EXERCISES: LabTask[] = [
  {
    id: 'ex-zwei-pcs',
    title: '1 · Das erste Netzwerk',
    difficulty: 'einfach',
    intro: 'Zwei PCs sollen über einen Switch miteinander kommunizieren. Verkabele die Geräte und vergib passende IP-Adressen.',
    goals: [
      { from: 'PC-1', to: 'PC-2', type: 'ping', expect: true, label: 'PC-1 erreicht PC-2 (Ping)' },
      { from: 'PC-2', to: 'PC-1', type: 'ping', expect: true, label: 'PC-2 erreicht PC-1 (Ping)' },
    ],
    hints: [
      'Wähle das Kabel-Werkzeug und verbinde beide PCs mit dem Switch. Danach braucht jeder PC eine IP-Adresse.',
      'Beide PCs müssen im selben Subnetz liegen, z. B. 192.168.10.0/24 (Maske 255.255.255.0). Ein Gateway ist nicht nötig, da kein fremdes Netz erreicht werden muss.',
      'Lösung: PC-1 ↔ Switch und PC-2 ↔ Switch verkabeln. PC-1: statisch 192.168.10.11 / 255.255.255.0, PC-2: statisch 192.168.10.12 / 255.255.255.0.',
    ],
    learn: { topic: 'Switch und Subnetz', text: 'Ein Switch verbindet Geräte im selben Netzsegment (OSI-Schicht 2). Ob sie sich per IP verstehen, entscheidet die Subnetzmaske: Nur Adressen mit gleichem Netzanteil erreichen sich direkt.' },
    xp: 40,
    build: () => {
      const b = new Builder();
      b.add('pc', 'PC-1', 260, 380, st(''));
      b.add('switch', 'Switch-1', 600, 380);
      b.add('pc', 'PC-2', 940, 380, st(''));
      return b.topo;
    },
  },
  {
    id: 'ex-subnetz',
    title: '2 · Falsche IP-Adresse',
    difficulty: 'einfach',
    intro: 'Der Empfangs-PC erreicht weder den Server noch den Drucker – alle anderen Geräte funktionieren. Finde den Fehler mit Verbindungstests.',
    goals: [
      { from: 'PC-Empfang', to: 'Server', type: 'file', expect: true, label: 'PC-Empfang öffnet die Dateifreigabe auf dem Server' },
      { from: 'PC-Empfang', to: 'Drucker', type: 'print', expect: true, label: 'PC-Empfang druckt auf dem Drucker' },
      { from: 'PC-Buchhaltung', to: 'Server', type: 'file', expect: true, label: 'PC-Buchhaltung arbeitet weiterhin' },
    ],
    hints: [
      'Vergleiche die IP-Adresse des Empfangs-PCs mit denen der anderen Geräte.',
      'Server, Drucker und Buchhaltung liegen in 192.168.10.0/24. Der Empfangs-PC hat eine Adresse aus 192.168.1.0/24 – er versucht, das Ziel über ein Gateway zu erreichen, das es nicht gibt.',
      'Lösung: PC-Empfang auf z. B. 192.168.10.40 / 255.255.255.0 umstellen (Gateway kann leer bleiben).',
    ],
    learn: { topic: 'Fehlersuche im Subnetz', text: 'Klassisches Vorgehen: Funktionierende und nicht funktionierende Geräte vergleichen (IP, Maske, Gateway). Ein Tippfehler im dritten Oktett verschiebt ein Gerät in ein anderes Netz.' },
    xp: 50,
    build: () => {
      const b = new Builder();
      const sw = b.add('switch', 'Switch-1', 600, 360);
      const srv = b.add('server', 'Server', 360, 170, st('192.168.10.10'), { services: { file: true } });
      const prn = b.add('printer', 'Drucker', 840, 170, st('192.168.10.30'));
      const pc1 = b.add('pc', 'PC-Buchhaltung', 360, 560, st('192.168.10.21'));
      const pc2 = b.add('pc', 'PC-Empfang', 840, 560, st('192.168.1.40', '192.168.1.1'));
      b.link(srv, 'eth0', sw, 'P1');
      b.link(prn, 'eth0', sw, 'P2');
      b.link(pc1, 'eth0', sw, 'P3');
      b.link(pc2, 'eth0', sw, 'P4');
      return b.topo;
    },
  },
  {
    id: 'ex-dhcp',
    title: '3 · DHCP einrichten',
    difficulty: 'mittel',
    intro: 'Drei neue PCs beziehen ihre Adresse automatisch, bekommen aber nur APIPA-Adressen. Richte auf dem Router einen DHCP-Bereich ein.',
    goals: [
      { from: 'PC-1', to: '192.168.20.1', type: 'ping', expect: true, label: 'PC-1 erreicht den Router' },
      { from: 'PC-2', to: '192.168.20.1', type: 'ping', expect: true, label: 'PC-2 erreicht den Router' },
      { from: 'PC-3', to: 'PC-1', type: 'ping', expect: true, label: 'PC-3 erreicht PC-1' },
    ],
    hints: [
      'Wähle den Router und sieh dir die Schnittstelle Gi0/0 an – dort lässt sich ein DHCP-Bereich aktivieren.',
      'Ein DHCP-Bereich braucht Start- und Endadresse im Netz der Schnittstelle (192.168.20.0/24), das Standardgateway (die Router-Adresse) und einen DNS-Server. Die Router-IP selbst darf nicht im Bereich liegen.',
      'Lösung: Router → Gi0/0 → DHCP aktivieren: Start 192.168.20.100, Ende 192.168.20.150, Gateway 192.168.20.1, DNS 192.168.20.1.',
    ],
    learn: { topic: 'DHCP (DORA)', text: 'Discover – Offer – Request – Acknowledge: Der Client ruft per Broadcast nach einem DHCP-Server. Broadcasts bleiben im eigenen Segment/VLAN – deshalb muss der DHCP-Server dort erreichbar sein (oder ein DHCP-Relay eingerichtet werden).' },
    xp: 70,
    build: () => {
      const b = new Builder();
      const r = b.add('router', 'Router-1', 600, 140);
      r.ifs![0].ip = '192.168.20.1';
      const sw = b.add('switch', 'Switch-1', 600, 360);
      const p1 = b.add('pc', 'PC-1', 300, 580);
      const p2 = b.add('pc', 'PC-2', 600, 580);
      const p3 = b.add('pc', 'PC-3', 900, 580);
      b.link(r, 'Gi0/0', sw, 'P1');
      b.link(p1, 'eth0', sw, 'P2');
      b.link(p2, 'eth0', sw, 'P3');
      b.link(p3, 'eth0', sw, 'P4');
      return b.topo;
    },
  },
  {
    id: 'ex-internet',
    title: '4 · Internetzugang',
    difficulty: 'mittel',
    intro: 'Das Büronetz läuft, aber ins Internet kommt niemand. Der Provider hat die WAN-Daten geschickt: Adresse 203.0.113.2/30, Gateway 203.0.113.1.',
    goals: [
      { from: 'PC-1', to: '8.8.8.8', type: 'ping', expect: true, label: 'PC-1 erreicht 8.8.8.8 im Internet' },
      { from: 'PC-1', to: 'example.com', type: 'web', expect: true, label: 'PC-1 öffnet die Webseite example.com' },
    ],
    hints: [
      'Der Router braucht drei Dinge für das Internet: eine Adresse am WAN-Anschluss (Gi0/1), eine Route ins Internet und NAT.',
      'WAN: 203.0.113.2 mit Maske 255.255.255.252 (/30). Default-Route: Ziel 0.0.0.0 / Maske 0.0.0.0 über Next Hop 203.0.113.1. NAT an der WAN-Schnittstelle übersetzt die privaten Adressen in die öffentliche WAN-Adresse – sonst finden Antworten nicht zurück.',
      'Lösung: Router → Gi0/1: IP 203.0.113.2, Maske 255.255.255.252, NAT an. Routen: 0.0.0.0 / 0.0.0.0 → 203.0.113.1.',
    ],
    learn: { topic: 'Default-Route und NAT', text: 'Private Adressen (RFC 1918) werden im Internet nicht geroutet. Der Router ersetzt per NAT/PAT die Absenderadresse durch seine öffentliche Adresse und merkt sich die Zuordnung, um Antworten zurückzuleiten.' },
    xp: 80,
    build: () => {
      const b = new Builder();
      const inet = b.add('internet', 'Internet', 600, 90);
      const r = b.add('router', 'Router-1', 600, 260);
      r.ifs![0].ip = '192.168.30.1';
      r.ifs![0].dhcp = { start: '192.168.30.100', end: '192.168.30.150', gateway: '192.168.30.1', dns: '8.8.8.8' };
      const sw = b.add('switch', 'Switch-1', 600, 440);
      const p1 = b.add('pc', 'PC-1', 420, 620);
      const p2 = b.add('pc', 'PC-2', 780, 620);
      b.link(inet, 'ISP', r, 'Gi0/1');
      b.link(r, 'Gi0/0', sw, 'P1');
      b.link(p1, 'eth0', sw, 'P2');
      b.link(p2, 'eth0', sw, 'P3');
      return b.topo;
    },
  },
  {
    id: 'ex-dns',
    title: '5 · Namensauflösung',
    difficulty: 'mittel',
    intro: 'Der PC soll die Dateifreigabe über den Namen „nas“ öffnen. Per IP-Adresse klappt es – per Name nicht. Gleich zwei Dinge sind falsch konfiguriert.',
    goals: [{ from: 'PC-1', to: 'nas', type: 'file', expect: true, label: 'PC-1 öffnet \\\\nas (Name wird per DNS aufgelöst)' }],
    hints: [
      'Teste zuerst „DNS-Abfrage“ von PC-1 zum eingetragenen DNS-Server. Dann den Namen „nas“.',
      'Der PC fragt den falschen DNS-Server (die Adresse gehört keinem Gerät). Außerdem zeigt der DNS-Eintrag „nas“ auf dem Server auf eine falsche IP-Adresse.',
      'Lösung: PC-1 → DNS-Server 192.168.40.10. Server-DC → DNS-Eintrag „nas“ auf 192.168.40.20 korrigieren.',
    ],
    learn: { topic: 'DNS-Fehler', text: 'Funktioniert der Zugriff per IP, aber nicht per Name, ist fast immer DNS die Ursache: falscher DNS-Server am Client, fehlender oder falscher A-Record oder ein nicht erreichbarer DNS-Server.' },
    xp: 70,
    build: () => {
      const b = new Builder();
      const sw = b.add('switch', 'Switch-1', 600, 360);
      const dc = b.add('server', 'Server-DC', 330, 170, st('192.168.40.10'), { services: { dns: { records: [{ name: 'nas', ip: '192.168.40.21' }, { name: 'server-dc', ip: '192.168.40.10' }] } } });
      const nas = b.add('nas', 'NAS-01', 870, 170, st('192.168.40.20'));
      const pc = b.add('pc', 'PC-1', 600, 600, st('192.168.40.50', '', '192.168.40.11'));
      b.link(dc, 'eth0', sw, 'P1');
      b.link(nas, 'eth0', sw, 'P2');
      b.link(pc, 'eth0', sw, 'P3');
      return b.topo;
    },
  },
  {
    id: 'ex-vlan',
    title: '6 · VLANs trennen',
    difficulty: 'schwer',
    intro: 'Der Gäste-Laptop hängt im selben Netz wie die Büro-PCs und kann auf sie zugreifen. Trenne ihn mit einem VLAN – die Büro-PCs müssen sich weiter erreichen.',
    goals: [
      { from: 'PC-Büro-1', to: 'PC-Büro-2', type: 'ping', expect: true, label: 'Büro-PCs erreichen sich' },
      { from: 'Gast-Laptop', to: 'PC-Büro-1', type: 'ping', expect: false, label: 'Gast-Laptop erreicht PC-Büro-1 NICHT' },
      { from: 'PC-Büro-2', to: 'Gast-Laptop', type: 'ping', expect: false, label: 'Büro erreicht den Gast-Laptop NICHT' },
    ],
    hints: [
      'Ein Managed Switch kann seine Ports verschiedenen VLANs zuordnen. Geräte in unterschiedlichen VLANs sind auf Schicht 2 getrennt.',
      'Die Ports der Büro-PCs bleiben in VLAN 1 (oder kommen gemeinsam in VLAN 10). Der Port des Gäste-Laptops wird als Access-Port einem anderen VLAN zugeordnet, z. B. VLAN 20. Dann erreicht kein ARP-Broadcast die Büro-PCs mehr – obwohl die IP-Adressen gleich bleiben.',
      'Lösung: Core-Switch → Port Gi1/0/3 (Gast-Laptop) → Modus Access, VLAN 20.',
    ],
    learn: { topic: 'VLAN', text: 'Ein VLAN (IEEE 802.1Q) bildet eine eigene Broadcast-Domäne auf einem gemeinsamen Switch. Access-Ports gehören genau einem VLAN, Trunk-Ports transportieren mehrere VLANs mit Tag. So trennt man z. B. Gäste-, Büro- und Telefonnetz.' },
    xp: 90,
    build: () => {
      const b = new Builder();
      const sw = b.add('mswitch', 'Core-Switch', 600, 330);
      const a = b.add('pc', 'PC-Büro-1', 300, 580, st('192.168.50.11'));
      const c = b.add('pc', 'PC-Büro-2', 600, 600, st('192.168.50.12'));
      const g = b.add('pc', 'Gast-Laptop', 900, 580, st('192.168.50.99'));
      b.link(a, 'eth0', sw, 'Gi1/0/1');
      b.link(c, 'eth0', sw, 'Gi1/0/2');
      b.link(g, 'eth0', sw, 'Gi1/0/3');
      return b.topo;
    },
  },
  {
    id: 'ex-intervlan',
    title: '7 · Inter-VLAN-Routing',
    difficulty: 'schwer',
    intro: 'Büro (VLAN 10, 192.168.10.0/24) und Drucker (VLAN 20, 192.168.20.0/24) sind getrennt. Das Büro soll trotzdem drucken können – über einen Router am Trunk („Router on a Stick“).',
    goals: [{ from: 'PC-Büro', to: 'Drucker', type: 'print', expect: true, label: 'PC-Büro druckt über den Router auf den Drucker in VLAN 20' }],
    hints: [
      'Der Router ist nur mit einem Kabel angeschlossen. Über dieses Kabel müssen beide VLANs laufen – der Switch-Port braucht dafür einen anderen Modus.',
      'Switch-Port Gi1/0/8 wird ein Trunk mit den erlaubten VLANs 10 und 20. Auf dem Router legst du an Gi0/0 zwei Subinterfaces an: eines mit VLAN-Tag 10 (Adresse 192.168.10.1/24) und eines mit Tag 20 (192.168.20.1/24). Diese Adressen sind die Gateways der Geräte.',
      'Lösung: Core-Switch Gi1/0/8: Trunk, erlaubte VLANs „10,20“. Router-1: „+ Subinterface“ an Gi0/0 mit VLAN 10, IP 192.168.10.1 /24 und mit VLAN 20, IP 192.168.20.1 /24.',
    ],
    learn: { topic: 'Router on a Stick', text: 'VLANs trennen Netze – zwischen ihnen vermittelt nur ein Router (oder Layer-3-Switch). Beim „Router on a Stick“ trägt ein einziger Trunk alle VLANs zum Router, der für jedes VLAN ein Subinterface mit 802.1Q-Tag hat.' },
    xp: 110,
    build: () => {
      const b = new Builder();
      const r = b.add('router', 'Router-1', 600, 120);
      const sw = b.add('mswitch', 'Core-Switch', 600, 340);
      sw.ports[0].vlan = 10;
      sw.ports[0].allowed = [10];
      sw.ports[1].vlan = 20;
      sw.ports[1].allowed = [20];
      const pc = b.add('pc', 'PC-Büro', 330, 580, st('192.168.10.11', '192.168.10.1'));
      const prn = b.add('printer', 'Drucker', 870, 580, st('192.168.20.30', '192.168.20.1'));
      b.link(pc, 'eth0', sw, 'Gi1/0/1');
      b.link(prn, 'eth0', sw, 'Gi1/0/2');
      b.link(r, 'Gi0/0', sw, 'Gi1/0/8');
      return b.topo;
    },
  },
  {
    id: 'ex-firewall',
    title: '8 · Firewall-Regeln',
    difficulty: 'schwer',
    intro: 'Der Webserver steht in der DMZ. Die Mitarbeiter-PCs sollen ihn per Web (TCP 80) erreichen – mehr nicht. Ping in die DMZ bleibt verboten, und der Webserver darf keine Verbindungen ins interne Netz aufbauen.',
    goals: [
      { from: 'PC-1', to: 'Webserver', type: 'web', expect: true, label: 'PC-1 öffnet die Webseite auf dem Webserver' },
      { from: 'PC-1', to: 'Webserver', type: 'ping', expect: false, label: 'Ping von PC-1 in die DMZ wird blockiert' },
      { from: 'Webserver', to: 'PC-1', type: 'ping', expect: false, label: 'Webserver erreicht das interne Netz NICHT' },
    ],
    hints: [
      'Die Firewall blockiert standardmäßig alles. Du brauchst genau eine Regel – so eng wie möglich.',
      'Eine Regel besteht aus Aktion, Quelle, Ziel, Protokoll und Port. Erlaube nur TCP Port 80 vom internen Netz 192.168.70.0/24 zum Webserver 10.0.0.10. Die Antworten des Webservers lässt die zustandsbehaftete Firewall automatisch durch. Die Standardrichtlinie bleibt „verbieten“.',
      'Lösung: Firewall → Regel hinzufügen: erlauben, Quelle 192.168.70.0/24, Ziel 10.0.0.10/32, Protokoll TCP, Port 80.',
    ],
    learn: { topic: 'Firewall und DMZ', text: 'Server, die von außen oder vielen Clients erreichbar sein müssen, kommen in eine DMZ. Grundprinzip: Alles verbieten, was nicht ausdrücklich erlaubt ist (Least Privilege). Eine zustandsbehaftete Firewall erlaubt Antworten auf zugelassene Verbindungen automatisch.' },
    xp: 110,
    build: () => {
      const b = new Builder();
      const fw = b.add('firewall', 'Firewall', 600, 330);
      fw.ifs![1].ip = '192.168.70.1';
      fw.ifs![2].ip = '10.0.0.1';
      const pc = b.add('pc', 'PC-1', 250, 330, st('192.168.70.10', '192.168.70.1'));
      const web = b.add('server', 'Webserver', 950, 330, st('10.0.0.10', '10.0.0.1'), { services: { web: true } });
      b.link(pc, 'eth0', fw, 'inside');
      b.link(web, 'eth0', fw, 'dmz');
      return b.topo;
    },
  },
];

/** Kundenprojekte (werden über Tickets beauftragt) */
export const PROJECTS: LabTask[] = [
  {
    id: 'proj-praxis',
    title: 'Zahnarztpraxis: Patienten-WLAN abtrennen',
    difficulty: 'schwer',
    intro: 'Das Patienten-WLAN hängt im Praxisnetz – Tablets im Wartezimmer könnten auf den Röntgen-Server zugreifen. Trenne das WLAN per VLAN vom Praxisnetz. Die Praxis-PCs müssen den Server weiter nutzen können.',
    goals: [
      { from: 'PC-Empfang', to: 'Röntgen-Server', type: 'file', expect: true, label: 'PC-Empfang erreicht die Röntgenbilder' },
      { from: 'PC-Behandlung', to: 'Röntgen-Server', type: 'file', expect: true, label: 'PC-Behandlung erreicht die Röntgenbilder' },
      { from: 'Patienten-Tablet', to: 'Röntgen-Server', type: 'ping', expect: false, label: 'Patienten-Tablet erreicht den Server NICHT' },
      { from: 'Patienten-Tablet', to: 'PC-Empfang', type: 'ping', expect: false, label: 'Patienten-Tablet erreicht die Praxis-PCs NICHT' },
    ],
    hints: [
      'Der Access Point im Wartezimmer ist an einen Port des Managed Switches angeschlossen. Alles, was über ihn kommt, landet im selben VLAN wie die Praxis-PCs.',
      'Ordne den Switch-Port des Access Points einem eigenen VLAN zu (Access-Port). Dann sind alle WLAN-Geräte auf Schicht 2 vom Praxisnetz getrennt.',
      'Lösung: Praxis-Switch → Port Gi1/0/4 (AP-Wartezimmer) → Access, VLAN 30.',
    ],
    learn: { topic: 'Gäste-WLAN', text: 'Gäste- oder Patienten-WLANs gehören immer in ein eigenes VLAN mit eigenem Adressbereich und dürfen nur ins Internet. Im Gesundheitswesen ist das wegen der besonders schützenswerten Gesundheitsdaten (Art. 9 DSGVO) Pflicht.' },
    xp: 0,
    build: () => {
      const b = new Builder();
      const sw = b.add('mswitch', 'Praxis-Switch', 600, 320);
      const srv = b.add('server', 'Röntgen-Server', 600, 110, st('192.168.22.10'), { services: { file: true } });
      const a = b.add('pc', 'PC-Empfang', 270, 520, st('192.168.22.11'));
      const c = b.add('pc', 'PC-Behandlung', 520, 600, st('192.168.22.12'));
      const ap = b.add('ap', 'AP-Wartezimmer', 860, 470, undefined, { ssid: 'Praxis-Gast' });
      const tab = b.add('pc', 'Patienten-Tablet', 1010, 640, st('192.168.22.50'));
      b.link(srv, 'eth0', sw, 'Gi1/0/1');
      b.link(a, 'eth0', sw, 'Gi1/0/2');
      b.link(c, 'eth0', sw, 'Gi1/0/3');
      b.link(ap, 'LAN', sw, 'Gi1/0/4');
      b.link(tab, 'WLAN', ap, 'WLAN', 'wifi');
      return b.topo;
    },
  },
  {
    id: 'proj-fahrschule',
    title: 'Fahrschule: Büronetz mit Internet',
    difficulty: 'mittel',
    intro: 'Die Fahrschule zieht um. Plane das neue Büronetz: Router mit Internetzugang (Provider: 203.0.113.2/30, Gateway 203.0.113.1), Switch, zwei PCs per DHCP und ein Netzwerkdrucker mit fester Adresse. Netz: 192.168.50.0/24.',
    goals: [
      { from: 'PC-Büro-1', to: '8.8.8.8', type: 'ping', expect: true, label: 'PC-Büro-1 hat Internet' },
      { from: 'PC-Büro-2', to: 'example.com', type: 'web', expect: true, label: 'PC-Büro-2 öffnet Webseiten' },
      { from: 'PC-Büro-1', to: 'Drucker', type: 'print', expect: true, label: 'PC-Büro-1 druckt auf dem Drucker' },
    ],
    hints: [
      'Verkabele zuerst: Internet ↔ Router (WAN), Router ↔ Switch, PCs und Drucker ↔ Switch. Dann Router-Schnittstellen, DHCP, Default-Route und NAT.',
      'LAN-Schnittstelle z. B. 192.168.50.1/24 mit DHCP-Bereich .100–.150 (Gateway 192.168.50.1, DNS 8.8.8.8). WAN 203.0.113.2/30 mit NAT, Default-Route 0.0.0.0/0 über 203.0.113.1. Der Drucker bekommt eine feste Adresse außerhalb des DHCP-Bereichs, z. B. 192.168.50.20.',
      'Lösung: Router Gi0/0 = 192.168.50.1/24 + DHCP (100–150, GW .1, DNS 8.8.8.8); Gi0/1 = 203.0.113.2 / 255.255.255.252 + NAT; Route 0.0.0.0/0.0.0.0 → 203.0.113.1; Drucker statisch 192.168.50.20/24, Gateway 192.168.50.1.',
    ],
    learn: { topic: 'Netzplanung', text: 'Eine saubere Netzplanung legt Adressbereich, Gateway, DHCP-Bereich und feste Adressen (Server, Drucker, Netzwerkgeräte) vorab fest – und dokumentiert alles in einem IP-Adressplan.' },
    xp: 0,
    build: () => {
      const b = new Builder();
      b.add('internet', 'Internet', 600, 80);
      const r = b.add('router', 'Router-1', 600, 250);
      const sw = b.add('switch', 'Switch-1', 600, 420);
      b.add('pc', 'PC-Büro-1', 330, 610);
      b.add('pc', 'PC-Büro-2', 600, 640);
      b.add('printer', 'Drucker', 870, 610, st(''));
      void r;
      void sw;
      return b.topo;
    },
  },
];

export const taskById = (id: string): LabTask | undefined => [...EXERCISES, ...PROJECTS].find((t) => t.id === id);
