<?php
/**
 * Projefi Conseil — réception des demandes du site (diagnostic, fiches, baromètre).
 *
 * À CONFIGURER CHEZ L'HÉBERGEUR (aucun identifiant n'est stocké ici) :
 *   - PROJEFI_DEST      : adresse de réception (par défaut aguida@projefi.ma)
 *   - PROJEFI_FROM      : adresse d'expédition autorisée par l'hébergeur (ex. noreply@projefi.ma)
 *   - PROJEFI_LOG       : (optionnel) chemin d'un journal hors dossier public, pour les tests
 * Ces valeurs se définissent en variables d'environnement (panneau de l'hébergeur ou .htaccess : SetEnv).
 * La fonction mail() de PHP doit être activée, ou remplacée par un envoi SMTP authentifié
 * (PHPMailer) si l'hébergeur l'exige : dans ce cas, les identifiants SMTP vont en variables
 * d'environnement, jamais dans ce fichier.
 *
 * PRÉREQUIS PHP : version 7.4 ou supérieure ; extensions json, mbstring et date (fuseau
 * Africa/Casablanca) ; fonction mail() autorisée ; dossier temporaire (sys_get_temp_dir) accessible
 * en écriture pour la limitation des envois.
 */

declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

function out(int $code, bool $ok, string $msg, array $fields = []): void {
    http_response_code($code);
    $r = ['ok' => $ok, 'message' => $msg];
    if ($fields) $r['champs'] = $fields;
    echo json_encode($r, JSON_UNESCAPED_UNICODE);
    exit;
}
/* Toute erreur imprévue renvoie une réponse JSON, jamais une page d'erreur HTML */
set_exception_handler(function (Throwable $e) { error_log('Projefi envoi.php : ' . $e->getMessage()); out(500, false, 'Erreur technique : la demande n’a pas été transmise.'); });
if (!extension_loaded('mbstring') || !extension_loaded('json')) out(500, false, 'Configuration du serveur incomplète (extensions PHP mbstring / json requises).');

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') out(405, false, 'Méthode non autorisée.');

$DEST = getenv('PROJEFI_DEST') ?: 'aguida@projefi.ma';
$FROM = getenv('PROJEFI_FROM') ?: 'noreply@projefi.ma';
$LOG  = getenv('PROJEFI_LOG') ?: '';

$raw = file_get_contents('php://input', false, null, 0, 20000);
$in = json_decode((string)$raw, true);
if (!is_array($in) || $in === [] || array_keys($in) === range(0, count($in) - 1)) out(400, false, 'Requête invalide.');   // un objet JSON est attendu

/* --- Contrôle des types : chaque champ attendu doit être une chaîne (ou absent) --- */
$STR = ['type', 'nom', 'entreprise', 'fonction', 'telephone', 'email', 'effectif', 'besoin', 'date', 'creneau',
        'formation', 'domaine', 'page', 'message', 'site_web'];
foreach ($STR as $k) if (array_key_exists($k, $in) && !is_string($in[$k]) && $in[$k] !== null) out(400, false, 'Format de données invalide.', [$k]);
if (array_key_exists('e', $in) && !is_int($in['e']) && !is_float($in['e'])) out(400, false, 'Format de données invalide.', ['e']);

/* --- Antispam : champ piège + délai minimal de remplissage --- */
if (!empty($in['site_web'])) out(200, true, 'Demande transmise.');            // robot : réponse neutre, rien n'est envoyé
$elapsed = (int)round((float)($in['e'] ?? 0));   // durée de remplissage mesurée par le navigateur (ms), sans dépendre de son horloge
if ($elapsed < 3000) out(429, false, 'Envoi trop rapide, merci de réessayer.');

/* --- Limitation des envois : 6 demandes / 10 minutes / adresse IP --- */
$ip = $_SERVER['REMOTE_ADDR'] ?? '0';
$rl = sys_get_temp_dir() . '/projefi_rl_' . hash('sha256', $ip);
$now = time();
/* Lecture et écriture du compteur sous un même verrou exclusif : deux envois simultanés ne peuvent pas
   lire le même état (opération atomique). */
$fh = @fopen($rl, 'c+');
if ($fh === false || !flock($fh, LOCK_EX)) out(503, false, 'Service momentanément indisponible. Merci de réessayer.');
$hits = array_filter(array_map('intval', preg_split('/\R/', (string)stream_get_contents($fh), -1, PREG_SPLIT_NO_EMPTY) ?: []), fn($x) => $x > $now - 600);
$over = count($hits) >= 6;
if (!$over) { $hits[] = $now; ftruncate($fh, 0); rewind($fh); fwrite($fh, implode("\n", $hits)); fflush($fh); }
flock($fh, LOCK_UN); fclose($fh);
if ($over) out(429, false, 'Trop de demandes. Merci de réessayer dans quelques minutes.');

/* --- Nettoyage et validation côté serveur --- */
function clean(?string $s, int $max): string {
    $s = trim((string)$s);
    $s = preg_replace('/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/u', '', $s) ?? '';
    return mb_substr($s, 0, $max);
}
function oneline(string $s): string { return trim(preg_replace('/[\r\n]+/', ' ', $s) ?? ''); }

$types = ['diagnostic' => 'Demande de diagnostic', 'fiche' => 'Demande de fiche de formation',
          'barometre' => 'Inscription au Baromètre 2027', 'enquete' => 'Participation à l’enquête du Baromètre',
          'autodiag' => 'Autodiagnostic ASK — résultat'];
$type = (string)($in['type'] ?? '');
if (!isset($types[$type])) out(400, false, 'Type de demande inconnu.');

$f = [
    'nom'        => oneline(clean($in['nom'] ?? '', 80)),
    'entreprise' => oneline(clean($in['entreprise'] ?? '', 120)),
    'fonction'   => oneline(clean($in['fonction'] ?? '', 80)),
    'telephone'  => oneline(clean($in['telephone'] ?? '', 30)),
    'email'      => oneline(clean($in['email'] ?? '', 120)),
    'effectif'   => oneline(clean($in['effectif'] ?? '', 40)),
    'besoin'     => oneline(clean($in['besoin'] ?? '', 120)),
    'date'       => oneline(clean($in['date'] ?? '', 10)),
    'creneau'    => oneline(clean($in['creneau'] ?? '', 60)),
    'formation'  => oneline(clean($in['formation'] ?? '', 200)),
    'domaine'    => oneline(clean($in['domaine'] ?? '', 120)),
    'page'       => oneline(clean($in['page'] ?? '', 120)),
    'message'    => clean($in['message'] ?? '', 1500),
];

$err = [];
if (mb_strlen($f['nom']) < 2) $err[] = 'nom';
if (mb_strlen($f['entreprise']) < 2) $err[] = 'entreprise';
/* Téléphone : mêmes règles que le navigateur — chiffres, espaces, + ( ) . - uniquement ; 9 à 15 chiffres */
function phone_ok(string $s): bool {
    if (!preg_match('/^[+\d][\d\s().-]*$/', $s)) return false;
    $n = strlen(preg_replace('/\D/', '', $s) ?? '');
    return $n >= 9 && $n <= 15;
}
if (in_array($type, ['diagnostic', 'autodiag'], true) && !phone_ok($f['telephone'])) $err[] = 'telephone';
if ($f['telephone'] !== '' && !in_array($type, ['diagnostic', 'autodiag'], true) && !phone_ok($f['telephone'])) $err[] = 'telephone';
if ($type !== 'diagnostic' && !filter_var($f['email'], FILTER_VALIDATE_EMAIL)) $err[] = 'email';
if ($type === 'diagnostic' && $f['email'] !== '' && !filter_var($f['email'], FILTER_VALIDATE_EMAIL)) $err[] = 'email';
if ($f['date'] !== '') {
    $tz = new DateTimeZone('Africa/Casablanca');
    /* Date calendaire réelle (refus du 30 février, etc.), à partir de demain, jour ouvré, horizon de 120 jours */
    $d = preg_match('/^\d{4}-\d{2}-\d{2}$/', $f['date']) ? DateTime::createFromFormat('!Y-m-d', $f['date'], $tz) : false;
    if ($d && $d->format('Y-m-d') !== $f['date']) $d = false;
    $today = new DateTime('today', $tz);
    $limit = (clone $today)->modify('+120 days');
    if (!$d || $d <= $today || $d > $limit || (int)$d->format('N') >= 6) $err[] = 'date';
}
$noms = ['nom' => 'nom', 'entreprise' => 'entreprise', 'telephone' => 'téléphone', 'email' => 'e-mail', 'date' => 'date souhaitée'];
if ($err) out(422, false, 'Certaines informations sont invalides : ' . implode(', ', array_map(fn($k) => $noms[$k] ?? $k, $err)) . '.', $err);

/* --- Composition et envoi --- */
$labels = ['nom' => 'Nom', 'entreprise' => 'Entreprise', 'fonction' => 'Fonction', 'telephone' => 'Téléphone',
           'email' => 'E-mail', 'effectif' => 'Effectif', 'besoin' => 'Besoin', 'date' => 'Date souhaitée',
           'creneau' => 'Créneau', 'domaine' => 'Domaine', 'formation' => 'Formation', 'page' => 'Page d’origine',
           'message' => 'Message'];
$body = $types[$type] . " — site Projefi Conseil\n\n";
foreach ($labels as $k => $l) if ($f[$k] !== '') $body .= $l . ' : ' . $f[$k] . "\n";
$body .= "\nReçu le " . (new DateTime('now', new DateTimeZone('Africa/Casablanca')))->format('d/m/Y à H:i') . " (heure du Maroc)\n";
if ($type === 'diagnostic') $body .= "Demande de rendez-vous à confirmer par le cabinet.\n";

$subject = $types[$type] . ' — ' . $f['entreprise'];
$headers = ['From: Site Projefi Conseil <' . $FROM . '>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: 8bit'];
if (filter_var($f['email'], FILTER_VALIDATE_EMAIL)) $headers[] = 'Reply-To: ' . $f['email'];

if ($LOG !== '') @file_put_contents($LOG, "=== " . date('c') . "\nTo: $DEST\nSubject: $subject\n" . implode("\n", $headers) . "\n\n$body\n", FILE_APPEND | LOCK_EX);

/* Expéditeur d'enveloppe (-f) : améliore la délivrabilité (SPF) chez la plupart des hébergeurs cPanel */
$sent = @mail($DEST, '=?UTF-8?B?' . base64_encode($subject) . '?=', $body, implode("\r\n", $headers), '-f' . $FROM);
if (!$sent) out(502, false, 'La transmission n’a pas abouti.');

/* Accusé de réception au prospect (si e-mail fourni) */
if (filter_var($f['email'], FILTER_VALIDATE_EMAIL)) {
    $ack = "Bonjour,\n\nNous avons bien reçu votre demande (" . mb_strtolower($types[$type]) . ").\n"
         . "Notre équipe revient vers vous rapidement.\n\nProjefi Conseil\n+212 6 61 89 61 26 · aguida@projefi.ma\n";
    @mail($f['email'], '=?UTF-8?B?' . base64_encode('Projefi Conseil — demande bien reçue') . '?=', $ack,
          implode("\r\n", ['From: Projefi Conseil <' . $FROM . '>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8']), '-f' . $FROM);
}
out(200, true, 'Demande transmise.');
