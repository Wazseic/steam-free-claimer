#!/usr/bin/env python3
"""
Steam Ücretsiz Oyun Otomatik Toplayıcı (CLI)
Termux (Android) ve PC Terminali için interaktif ve --oto modlu konsol uygulaması.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import requests
from rich import box
from rich.console import Console
from rich.panel import Panel
from rich.prompt import Prompt
from rich.table import Table

GAMERPOWER_API_URL = "https://www.gamerpower.com/api/giveaways?platform=steam&type=game"
STEAM_USERDATA_URL = "https://store.steampowered.com/dynamicstore/userdata/"
STEAM_APPDETAILS_URL = "https://store.steampowered.com/api/appdetails"
STEAM_ADD_LICENSE_URL = "https://store.steampowered.com/freelicense/addfreelicense/{sub_id}"

SESSION_FILE = Path(__file__).resolve().parent / "session.json"
APP_ID_REGEX = re.compile(r"store\.steampowered\.com/app/(\d+)", re.IGNORECASE)

PURCHASE_MESSAGES: Dict[int, Tuple[str, str]] = {
    1: ("green", "Kütüphaneye başarıyla eklendi."),
    9: ("yellow", "Bu oyun zaten kütüphanenizde mevcut."),
    14: ("red", "Steam hesabınız bu lisans için uygun değil."),
    24: ("red", "Lisans bu bölge veya hesap için geçersiz."),
    53: ("yellow", "Steam istek limiti aşıldı, biraz bekleyip tekrar deneyin."),
}

console = Console()


@dataclass
class FreeGameCandidate:
    giveaway_id: int
    app_id: str
    sub_id: int
    title: str
    worth: str
    end_date: str


def extract_app_id(text: Optional[str]) -> Optional[str]:
    """Metin veya URL içerisinden Steam App ID değerini ayıklar."""
    if not text or not isinstance(text, str):
        return None
    match = APP_ID_REGEX.search(text)
    return match.group(1) if match else None


def parse_selection(user_input: str, total_items: int) -> List[int]:
    """
    Kullanıcı girişini (örn. '1,3', '1-3', 'hepsi') 0-tabanlı indeks listesine çevirir.
    Geçersiz girişlerde ValueError fırlatır.
    """
    cleaned = user_input.strip().lower()
    if not cleaned:
        raise ValueError("Boş seçim yaptınız.")

    if cleaned in ("hepsi", "tumu", "tümü", "all", "*"):
        return list(range(total_items))

    if cleaned in ("iptal", "cikis", "çıkış", "q", "exit"):
        return []

    selected: Set[int] = set()
    parts = [part.strip() for part in cleaned.split(",") if part.strip()]
    for part in parts:
        if "-" in part:
            bounds = part.split("-", 1)
            if len(bounds) != 2 or not bounds[0].isdigit() or not bounds[1].isdigit():
                raise ValueError(f"Geçersiz aralık ifadesi: '{part}'")
            start_num, end_num = int(bounds[0]), int(bounds[1])
            if start_num < 1 or end_num > total_items or start_num > end_num:
                raise ValueError(f"Aralık sınır dışında: '{part}' (1-{total_items})")
            for idx in range(start_num - 1, end_num):
                selected.add(idx)
        else:
            if not part.isdigit():
                raise ValueError(f"Geçersiz numara: '{part}'")
            num = int(part)
            if num < 1 or num > total_items:
                raise ValueError(f"Sıra numarası 1 ile {total_items} arasında olmalıdır: {num}")
            selected.add(num - 1)

    return sorted(selected)


def filter_unowned_packages(
    package_ids: List[int],
    owned_packages: Set[int],
    app_id: Optional[str] = None,
    owned_apps: Optional[Set[int]] = None,
) -> List[int]:
    """Kullanıcının kütüphanesinde zaten bulunan paketleri eler."""
    if app_id and owned_apps and app_id.isdigit() and int(app_id) in owned_apps:
        return []
    return [pkg for pkg in package_ids if pkg not in owned_packages]


def interpret_purchase_result(payload: Any) -> Tuple[bool, int, str, str]:
    """
    Steam addfreelicense yanıtını çözümler.
    Dönüş: (basarili_mi, kod, renk, mesaj)
    """
    if isinstance(payload, dict) and "purchaseresultdetail" in payload:
        code = int(payload["purchaseresultdetail"])
        color, msg = PURCHASE_MESSAGES.get(code, ("red", f"Eklenemedi (Steam Kod: {code})."))
        return (code == 1, code, color, msg)

    if isinstance(payload, dict) and payload.get("success") == 1:
        return (True, 1, "green", "Kütüphaneye başarıyla eklendi.")

    if isinstance(payload, list) and len(payload) == 0:
        return (True, 1, "green", "Kütüphaneye başarıyla eklendi.")

    return (False, -1, "red", "Beklenmeyen Steam yanıtı alındı.")


def request_with_retry(
    session: requests.Session,
    method: str,
    url: str,
    max_retries: int = 3,
    backoff_base: float = 1.0,
    **kwargs: Any,
) -> requests.Response:
    """API hız sınırlarına (HTTP 429) ve geçici ağ hatalarına dayanıklı istek yardımcısı."""
    kwargs.setdefault("timeout", 20)
    last_exc: Optional[Exception] = None

    for attempt in range(max_retries + 1):
        try:
            response = session.request(method, url, **kwargs)
            if response.status_code == 429 or 500 <= response.status_code < 600:
                if attempt < max_retries:
                    retry_after = response.headers.get("Retry-After")
                    wait_sec = (
                        float(retry_after)
                        if retry_after and retry_after.isdigit()
                        else backoff_base * (2 ** attempt)
                    )
                    time.sleep(min(wait_sec, 15.0))
                    continue
            return response
        except requests.RequestException as exc:
            last_exc = exc
            if attempt < max_retries:
                time.sleep(backoff_base * (2 ** attempt))
                continue

    if last_exc:
        raise last_exc
    raise RuntimeError(f"İstek başarısız oldu: {url}")


def prompt_and_save_session(session_path: Path = SESSION_FILE) -> Dict[str, str]:
    """Kullanıcıdan tarayıcı çerezlerini ister ve yerel session.json dosyasına kaydeder."""
    guide_text = (
        "[bold cyan]Steam Oturum Çerezleri Kurulumu[/bold cyan]\n\n"
        "Bu uygulama şifre veya API anahtarı saklamaz; yalnızca tarayıcınızdaki aktif\n"
        "Steam oturum çerezlerini kullanır.\n\n"
        "[bold]Çerezleri nasıl bulabilirsiniz?[/bold]\n"
        "1. Tarayıcınızda [underline]https://store.steampowered.com[/underline] adresine girip oturum açın.\n"
        "2. Geliştirici Araçları (F12) -> [bold]Application / Depolama -> Cookies[/bold] bölümünü açın.\n"
        "   (Android Kiwi/Mises tarayıcıda Cookie-Editor eklentisi veya DevTools kullanabilirsiniz.)\n"
        "3. [bold]sessionid[/bold] ve [bold]steamLoginSecure[/bold] değerlerini aşağıya yapıştırın."
    )
    console.print(Panel(guide_text, title="İlk Kurulum", border_style="cyan"))

    while True:
        session_id = Prompt.ask("[bold]sessionid[/bold] değerini girin").strip()
        if session_id:
            break
        console.print("[red]sessionid değeri boş bırakılamaz.[/red]")

    while True:
        login_secure = Prompt.ask("[bold]steamLoginSecure[/bold] değerini girin").strip()
        if login_secure:
            break
        console.print("[red]steamLoginSecure değeri boş bırakılamaz.[/red]")

    data = {
        "sessionid": session_id,
        "steamLoginSecure": login_secure,
    }
    session_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    try:
        os.chmod(session_path, 0o600)
    except OSError:
        pass

    console.print(f"[green]Oturum bilgileri güvenli şekilde kaydedildi:[/green] {session_path}\n")
    return data


def load_session_cookies(
    session_path: Path = SESSION_FILE,
    force_reset: bool = False,
) -> Dict[str, str]:
    """Kayıtlı session.json dosyasını okur veya yoksa kullanıcıdan alır."""
    if force_reset or not session_path.exists():
        return prompt_and_save_session(session_path)

    try:
        data = json.loads(session_path.read_text(encoding="utf-8"))
        if not data.get("sessionid") or not data.get("steamLoginSecure"):
            console.print("[yellow]session.json eksik görünüyor, yeniden kurulum başlatılıyor.[/yellow]")
            return prompt_and_save_session(session_path)
        return {
            "sessionid": str(data["sessionid"]).strip(),
            "steamLoginSecure": str(data["steamLoginSecure"]).strip(),
        }
    except (json.JSONDecodeError, OSError):
        console.print("[yellow]session.json okunamadı, yeniden kurulum başlatılıyor.[/yellow]")
        return prompt_and_save_session(session_path)


def build_http_session(cookies: Dict[str, str]) -> requests.Session:
    """Steam ve GamerPower istekleri için yapılandırılmış requests oturumu oluşturur."""
    sess = requests.Session()
    sess.headers.update(
        {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/131.0.0.0 Safari/537.36"
            ),
            "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
        }
    )
    sess.cookies.set("sessionid", cookies["sessionid"], domain="store.steampowered.com", path="/")
    sess.cookies.set(
        "steamLoginSecure",
        cookies["steamLoginSecure"],
        domain="store.steampowered.com",
        path="/",
    )
    return sess


def fetch_owned_library(session: requests.Session) -> Tuple[Set[int], Set[int]]:
    """Kullanıcının Steam kütüphanesindeki sahip olunan paket ve uygulama ID'lerini çeker."""
    res = request_with_retry(session, "GET", STEAM_USERDATA_URL)
    res.raise_for_status()
    data = res.json()

    owned_packages = {int(x) for x in data.get("rgOwnedPackages", []) if str(x).isdigit()}
    owned_apps = {int(x) for x in data.get("rgOwnedApps", []) if str(x).isdigit()}
    return owned_packages, owned_apps


def resolve_app_id(session: requests.Session, giveaway: Dict[str, Any]) -> Optional[str]:
    """GamerPower çekiliş objesinden Steam App ID bilgisini ayıklar."""
    for field in ("open_giveaway_url", "gamerpower_url", "instructions", "description"):
        found = extract_app_id(giveaway.get(field))
        if found:
            return found

    open_url = giveaway.get("open_giveaway_url")
    if open_url:
        try:
            res = request_with_retry(session, "GET", open_url, max_retries=1, allow_redirects=True)
            found_url = extract_app_id(res.url)
            if found_url:
                return found_url
            return extract_app_id(res.text)
        except requests.RequestException:
            return None
    return None


def fetch_app_packages(session: requests.Session, app_id: str) -> Tuple[List[int], Optional[str]]:
    """Steam appdetails üzerinden uygulamanın subid (packages) listesini çeker."""
    time.sleep(0.3)
    res = request_with_retry(
        session,
        "GET",
        STEAM_APPDETAILS_URL,
        params={"appids": app_id, "l": "turkish"},
    )
    res.raise_for_status()
    payload = res.json()
    entry = payload.get(str(app_id), {})
    if not entry.get("success") or not entry.get("data"):
        return [], None

    app_data = entry["data"]
    packages: List[int] = []
    seen: Set[int] = set()

    for pkg in app_data.get("packages", []):
        if isinstance(pkg, int) and pkg > 0 and pkg not in seen:
            seen.add(pkg)
            packages.append(pkg)

    for group in app_data.get("package_groups", []):
        for sub in group.get("subs", []):
            is_free = (
                sub.get("is_free_license")
                or sub.get("percent_savings_text") == "-100%"
                or sub.get("price_in_cents_with_discount") == 0
            )
            pkg_id = sub.get("packageid")
            if is_free and isinstance(pkg_id, int) and pkg_id > 0 and pkg_id not in seen:
                seen.add(pkg_id)
                packages.append(pkg_id)

    return packages, app_data.get("name")


def scan_unowned_free_games(session: requests.Session) -> List[FreeGameCandidate]:
    """GamerPower ve Steam API ile kütüphanede olmayan %100 indirimli oyunları tarar."""
    gp_res = request_with_retry(session, "GET", GAMERPOWER_API_URL)
    if gp_res.status_code == 404:
        return []
    gp_res.raise_for_status()

    raw_giveaways = gp_res.json()
    if isinstance(raw_giveaways, dict) and raw_giveaways.get("status") == 0:
        return []
    if not isinstance(raw_giveaways, list):
        return []

    owned_packages, owned_apps = fetch_owned_library(session)
    if not owned_packages and not owned_apps:
        console.print(
            "[yellow]Uyarı:[/yellow] Kütüphane listesi boş döndü. "
            "Çerezlerin süresi dolmuş olabilir veya hesabınızda henüz oyun bulunmuyor."
        )

    candidates: List[FreeGameCandidate] = []
    seen_app_ids: Set[str] = set()

    for item in raw_giveaways:
        if str(item.get("status", "active")).lower() != "active":
            continue

        app_id = resolve_app_id(session, item)
        if not app_id or app_id in seen_app_ids:
            continue
        seen_app_ids.add(app_id)

        packages, steam_title = fetch_app_packages(session, app_id)
        available = filter_unowned_packages(
            packages,
            owned_packages=owned_packages,
            app_id=app_id,
            owned_apps=owned_apps,
        )
        if not available:
            continue

        candidates.append(
            FreeGameCandidate(
                giveaway_id=int(item.get("id", 0)),
                app_id=app_id,
                sub_id=available[0],
                title=steam_title or str(item.get("title") or f"Steam Oyunu #{app_id}"),
                worth=str(item.get("worth") or "Ücretsiz"),
                end_date=str(item.get("end_date") or "Süreli"),
            )
        )

    return candidates


def render_games_table(games: List[FreeGameCandidate]) -> None:
    """Bulunan oyunları Rich kütüphanesiyle renkli Türkçe terminal tablosunda gösterir."""
    table = Table(
        title="Kütüphanede Olmayan Ücretsiz Steam Oyunları",
        box=box.ROUNDED,
        header_style="bold cyan",
        border_style="bright_blue",
    )
    table.add_column("Sıra No", justify="right", style="bold yellow", no_wrap=True)
    table.add_column("Oyun Adı", style="bold white")
    table.add_column("Paket ID", justify="right", style="cyan", no_wrap=True)
    table.add_column("App ID", justify="right", style="dim", no_wrap=True)
    table.add_column("Değer", justify="right", style="green", no_wrap=True)

    for index, game in enumerate(games, start=1):
        table.add_row(
            str(index),
            game.title,
            str(game.sub_id),
            game.app_id,
            game.worth,
        )

    console.print(table)


def claim_game_license(
    session: requests.Session,
    session_id: str,
    game: FreeGameCandidate,
) -> Tuple[bool, int, str, str]:
    """Seçilen subId için Steam freelicense POST isteği gönderir."""
    url = STEAM_ADD_LICENSE_URL.format(sub_id=game.sub_id)
    res = request_with_retry(
        session,
        "POST",
        url,
        data={"ajax": "1", "sessionid": session_id},
        headers={
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "X-Requested-With": "XMLHttpRequest",
            "Origin": "https://store.steampowered.com",
            "Referer": f"https://store.steampowered.com/app/{game.app_id}/",
        },
    )

    if res.status_code != 200:
        return (False, res.status_code, "red", f"HTTP {res.status_code} hatası oluştu.")

    try:
        payload = res.json()
    except ValueError:
        return (False, -1, "red", "Steam geçersiz JSON döndürdü. Çerezlerinizi yenileyin.")

    return interpret_purchase_result(payload)


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Steam Ücretsiz Oyun Otomatik Toplayıcı (Termux ve PC Terminali)"
    )
    parser.add_argument(
        "--oto",
        action="store_true",
        help="Soru sormadan bulunan tüm ücretsiz oyunları otomatik olarak kütüphaneye ekler.",
    )
    parser.add_argument(
        "--oturum-sifirla",
        action="store_true",
        help="Kayıtlı session.json dosyasını silip çerez bilgilerini yeniden ister.",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    console.print(
        Panel.fit(
            "[bold cyan]Steam Ücretsiz Oyun Otomatik Toplayıcı[/bold cyan]\n"
            "[dim]Çapraz Platform CLI · Şifre ve API anahtarı saklamaz[/dim]",
            border_style="blue",
        )
    )

    cookies = load_session_cookies(force_reset=args.oturum_sifirla)
    http_session = build_http_session(cookies)

    with console.status("[cyan]GamerPower ve Steam mağaza verileri taranıyor...[/cyan]"):
        try:
            games = scan_unowned_free_games(http_session)
        except requests.RequestException as exc:
            console.print(f"[bold red]Ağ Hatası:[/bold red] {exc}")
            return 1
        except Exception as exc:
            console.print(f"[bold red]Tarama Hatası:[/bold red] {exc}")
            return 1

    if not games:
        console.print("[bold green]Harika![/bold green] Kütüphanenizde olmayan aktif ücretsiz Steam oyunu bulunamadı.")
        return 0

    render_games_table(games)

    if args.oto:
        selected_indices = list(range(len(games)))
        console.print(f"[cyan]--oto modu aktif:[/cyan] {len(games)} oyun otomatik olarak eklenecek.")
    else:
        while True:
            raw_choice = Prompt.ask(
                "\nEklemek istediğiniz oyunların sıra numaralarını girin "
                "(örn. [bold]1,3[/bold] | [bold]1-3[/bold] | [bold]hepsi[/bold] | [bold]iptal[/bold])",
                default="hepsi",
            )
            try:
                selected_indices = parse_selection(raw_choice, len(games))
                break
            except ValueError as err:
                console.print(f"[red]{err}[/red]")

    if not selected_indices:
        console.print("[yellow]İşlem kullanıcı tarafından iptal edildi.[/yellow]")
        return 0

    success_count = 0
    for idx in selected_indices:
        game = games[idx]
        time.sleep(0.4)
        ok, code, color, message = claim_game_license(http_session, cookies["sessionid"], game)
        if ok:
            success_count += 1
        console.print(
            f"• [bold]{game.title}[/bold] (Paket {game.sub_id}): "
            f"[{color}]{message}[/{color}] [dim](purchaseresultdetail={code})[/dim]"
        )

    console.print(
        f"\n[bold cyan]Özet:[/bold cyan] Seçilen {len(selected_indices)} oyundan "
        f"[bold green]{success_count}[/bold green] tanesi kütüphanenize eklendi."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
