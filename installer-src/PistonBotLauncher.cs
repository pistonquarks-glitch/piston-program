using System;
using System.Diagnostics;
using System.IO;
using System.Net;

// PistonBot.exe - lanzador del instalador sellado.
// Descarga el instalador (install-piston-bot.ps1) y el motor conversacional
// desde https://pistonquarks.store/downloads y ejecuta la instalacion sellada
// (correo + WhatsApp + huella de PC + serial de instalacion).
class Program
{
    const string Base = "https://pistonquarks.store/downloads/";

    static void Main(string[] args)
    {
        Console.Title = "PistonBot - Instalador sellado";
        try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; } catch { }
        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PistonBot", "setup");
        Directory.CreateDirectory(dir);
        string ps1 = Path.Combine(dir, "install-piston-bot.ps1");
        string zip = Path.Combine(dir, "motor-conversacional.zip");

        Console.WriteLine("PistonBot: descargando instalador sellado...");
        using (var wc = new WebClient())
        {
            wc.DownloadFile(Base + "install-piston-bot.ps1", ps1);
            if (!File.Exists(zip))
            {
                try { Console.WriteLine("PistonBot: descargando motor conversacional..."); wc.DownloadFile(Base + "motor-conversacional.zip", zip); }
                catch (Exception ex) { Console.WriteLine("Aviso: no se pudo descargar el motor: " + ex.Message); }
            }
        }

        var psi = new ProcessStartInfo("powershell.exe",
            "-NoProfile -ExecutionPolicy Bypass -File \"" + ps1 + "\"");
        psi.UseShellExecute = false;
        var p = Process.Start(psi);
        if (p != null) p.WaitForExit();

        Console.WriteLine("Listo. Presiona una tecla para cerrar.");
        try { Console.ReadKey(true); } catch { }
    }
}
