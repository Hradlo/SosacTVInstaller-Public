# Sosáč TV Installer

Neoficiální průvodce instalací aplikací na Samsung Smart TV s Tizenem. Vyhledá TV v domácí síti, vytvoří podpis pro dané zařízení a nahraje zvolený balíček.

| 1. Stáhněte instalátor do počítače | 2. Stáhněte aplikaci pro TV |
| --- | --- |
| [Windows x64 · EXE](https://github.com/Hradlo/SosacTVInstaller-Public/releases/latest/download/SosacTVInstaller-Windows-x64.exe) · [Mac Apple Silicon · ZIP](https://github.com/Hradlo/SosacTVInstaller-Public/releases/latest/download/SosacTVInstaller-macOS-arm64.zip) | Sosáč Player pro Tizen 4.0+ · [WGT](https://github.com/Hradlo/SosacPlayer-Public/releases/latest/download/SosacPlayer-Tizen.wgt) nebo [ZIP](https://github.com/Hradlo/SosacPlayer-Public/releases/latest/download/SosacPlayer-Tizen.zip) |

Na Windows spusťte EXE, na Macu rozbalte ZIP s instalátorem. **ZIP s přehrávačem nerozbalujte.** Windows EXE nemá podpis Authenticode, macOS používá místní podpis bez notarizace. Otisky souborů najdete v [posledním vydání](https://github.com/Hradlo/SosacTVInstaller-Public/releases/latest).

<p align="center">
  <img src="instalator.png" width="640" alt="Sosáč TV Installer 0.3.3 se zvoleným přehrávačem ve formátu WGT před podpisem a instalací na Samsung TV"><br>
  <em>Ukázka před instalací. IP adresy a identifikátor TV jsou ilustrační.</em>
</p>

## Instalace a aktualizace

Windows x64 a macOS Apple Silicon. Na cílovém počítači není potřeba Tizen Studio. Pro první instalaci na novou TV je potřeba účet Samsung Developers, internet a místní síť s TV.

**Musí být na TV stejný účet Samsung?** [Návod Samsungu k certifikátům](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html) shodu účtů neuvádí jako podmínku. K vydání certifikátu potřebujete účet Samsung Developers a identifikátor cílové TV (DUID), který instalátor načte automaticky. Při aktualizaci potřebujete původní certifikát autora. Samotné přihlášení ke stejnému účtu ho neobnoví.

1. V Aplikacích na TV zadejte 12345, zapněte Developer Mode, zadejte adresu počítače a restartujte TV. Pokud kód nereaguje, zkuste ho v **Aplikace → Nastavení aplikací**. Při více adresách vyberte tu ze stejné sítě jako TV.
2. Klikněte na **Vyhledat televizi**. Pokud přes SSDP odpoví více televizí, vyberte jednu podle IP. Od verze 0.3.1 hledá instalátor dvakrát a lokálně si pamatuje IP a otisk DUID poslední ověřené TV. Když na hledání nikdo neodpoví, zkusí poslední adresu a zkontroluje shodu zařízení. Při prvním použití můžete zvolit **Zadat IP ručně**. Pokud macOS blokuje přístup, povolte aplikaci v Nastavení systému → Soukromí a zabezpečení → Místní síť. Před přenosem se DUID znovu ověřuje.
3. Přes **Vybrat** zvolte důvěryhodnou webovou aplikaci Tizen TV (ZIP nebo WGT do 32 MB, po rozbalení do 64 MB, `config.xml` v kořeni). Záhlaví ukazuje verzi instalátoru. U souboru zkontrolujte název, verzi z `config.xml` a ID. Instalátor nahradí podpisy v pracovní kopii a původní soubor zachová.
4. Zvolte **Podepsat a nainstalovat**. Při první instalaci se v prohlížeči přihlaste k Samsung Developers a vraťte se do instalátoru. Při aktualizaci instalátor zkontroluje uložený podpis. Nechte TV zapnutou až do potvrzení instalace.

Samsung obdrží žádosti o veřejné certifikáty včetně DUID. Přihlášení používá krátkodobý místní callback na localhost:4794. Heslo se zadává na webu Samsungu. Profil včetně soukromých klíčů se šifruje přes Electron safeStorage v datech aplikace pod otiskem DUID. Zachovejte stejný počítač a účet. Chybí import existujícího autora, export zálohy i obnova vypršelého autora. Pro dříve ručně podepsané instalace používejte dosavadní postup. Nástroj nikdy neodinstalovává.

## Mac: TV se nenajde ani po zadání IP

V Nastavení systému → Soukromí a zabezpečení → Místní síť povolte **Sosac TV Installer**. Pokud v seznamu chybí, na macOS 27.2 a novějším klikněte dole na **+** a přidejte přímo tu kopii `Sosac TV Installer.app`, kterou spouštíte. Ukončete ji přes ⌘Q, znovu otevřete a zvolte **Vyhledat televizi**. Při zablokovaném přístupu nepomůže ani ruční zadání IP.

## Vývoj

V kořeni repozitáře spusťte `npm ci`, ve složce `tv-installer` pak `npm ci`, `npm test`, `npm run mac` a `npm run win`. Referenční prostředí: macOS Apple Silicon a Node.js 26. Testy si připravují vlastní zkušební balíček. Instalátor žádnou TV aplikaci neobsahuje ani nestahuje. Verze 0.3.3 zná otisk SHA-256 veřejného ZIPu Sosáč Player 1.0.12. U novějších vydání ověřte otisk proti příslušnému vydání přehrávače.

## Licence a zdroje

Zdrojový kód instalátoru je k dispozici pod [GNU GPL verze 3](LICENSE) bez záruky. Licence instalátoru se nevztahuje na samostatně stahovaný [Sosáč Player](https://github.com/Hradlo/SosacPlayer-Public).

Použité zdroje: [tizen.js](https://github.com/reisxd/tizen.js/tree/45b00106149d0c8eff74ead4a979c909dd80efd6) (GPL-3.0-only, podpis a CSR), popis komunikace s účtem a CA v [tizen-cert-cli](https://github.com/gifflet/tizen-cert-cli), veřejné certifikáty CA z [Samsung Certificate Extension 2.0.75](https://download.tizen.org/sdk/extensions/tizen-certificate-extension_2.0.75.zip). Dostupnost rozhraní Samsungu se může změnit. Do hlášení problémů nevkládejte přihlašovací údaje, klíče, DUID ani uložený profil.
