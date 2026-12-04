<?php
/**
 * Projefi — mise à jour automatique du site depuis GitHub.
 * À placer dans le dossier personnel de l'hébergement (au même niveau que public_html, PAS dedans).
 * Lancé par une tâche Cron : il vérifie s'il y a une nouvelle version sur GitHub,
 * et si oui, recopie le dossier site/ du dépôt dans public_html.
 * Il ne supprime jamais rien sur le serveur (OLD, fichier Google, etc. sont conservés).
 */
declare(strict_types=1);
$REPO   = 'Projefi/projefi-site';
$BRANCH = 'main';
$DEST   = __DIR__ . '/public_html';
$STATE  = __DIR__ . '/.projefi-deploy-version';
$LOG    = __DIR__ . '/projefi-deploy.log';

function logm(string $m): void { global $LOG; @file_put_contents($LOG, date('Y-m-d H:i:s') . ' ' . $m . "\n", FILE_APPEND); }
function get(string $url): ?string {
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_TIMEOUT => 120,
        CURLOPT_USERAGENT => 'projefi-deploy', CURLOPT_HTTPHEADER => ['Accept: application/vnd.github+json']]);
    $r = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    return ($r !== false && $code === 200) ? $r : null;
}
if (!is_dir($DEST)) { logm('ERREUR : public_html introuvable'); exit(1); }
$info = get("https://api.github.com/repos/$REPO/commits/$BRANCH");
$sha = $info ? (json_decode($info, true)['sha'] ?? '') : '';
if ($sha === '') { logm('GitHub injoignable, réessai au prochain passage'); exit(0); }
if (@file_get_contents($STATE) === $sha) exit(0);          // rien de nouveau
$zip = get("https://codeload.github.com/$REPO/zip/refs/heads/$BRANCH");
if ($zip === null) { logm('Téléchargement impossible'); exit(1); }
$tmp = sys_get_temp_dir() . '/projefi-' . bin2hex(random_bytes(4));
mkdir($tmp); file_put_contents("$tmp/site.zip", $zip);
$z = new ZipArchive();
if ($z->open("$tmp/site.zip") !== true) { logm('Archive illisible'); exit(1); }
$n = 0;
for ($i = 0; $i < $z->numFiles; $i++) {
    $name = $z->getNameIndex($i);
    $p = strpos($name, '/site/');                         // projefi-site-main/site/...
    if ($p === false || substr($name, -1) === '/') continue;
    $rel = substr($name, $p + 6);
    if ($rel === '' || strpos($rel, '..') !== false) continue;
    $target = $DEST . '/' . $rel;
    if (!is_dir(dirname($target))) mkdir(dirname($target), 0755, true);
    $data = $z->getFromIndex($i);
    if (!is_file($target) || md5_file($target) !== md5($data)) { file_put_contents($target, $data); $n++; }
}
$z->close(); @unlink("$tmp/site.zip"); @rmdir($tmp);
file_put_contents($STATE, $sha);
logm("Mise à jour OK ($n fichiers modifiés) — version " . substr($sha, 0, 7));
