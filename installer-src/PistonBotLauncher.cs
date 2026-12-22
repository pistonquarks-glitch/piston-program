using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

// PistonBot.exe - Instalador sellado de Piston Bot.
// Interfaz grafica: correo + WhatsApp, instala el motor, muestra la serie
// asignada y deja listo el paso del QR de WhatsApp en el panel local.
namespace PistonBotInstaller
{
    static class Program
    {
        public const string Build = "1.9.3";
        public const string Base = "https://pistonquarks.store/downloads/";
        public const string ManifestUrl = "https://pistonquarks.store/piston-bot-version.json";

        [STAThread]
        static void Main(string[] args)
        {
            bool justUpdated = false;
            for (int i = 0; i < args.Length; i++) if (args[i] == "--updated") justUpdated = true;
            try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm(justUpdated));
        }
    }

    class InstallerForm : Form
    {
        static readonly Color Bg = Color.FromArgb(7, 11, 10);
        static readonly Color Card = Color.FromArgb(15, 23, 21);
        static readonly Color Neon = Color.FromArgb(52, 211, 153);
        static readonly Color Cyan = Color.FromArgb(34, 211, 238);
        static readonly Color Ink = Color.FromArgb(236, 253, 245);
        static readonly Color Muted = Color.FromArgb(147, 181, 171);
        static readonly Color Line = Color.FromArgb(40, 70, 60);

        readonly bool _justUpdated;
        Panel _step1;
        Panel _step2;
        TextBox _email;
        TextBox _phone;
        ComboBox _plan;
        Button _install;
        ProgressBar _progress;
        TextBox _log;
        Label _status;
        Label _serial;
        Label _instanceInfo;
        Button _openPanel;
        string _panelPort = "2016";
        bool _running;

        public InstallerForm(bool justUpdated)
        {
            _justUpdated = justUpdated;
            Text = "Piston Bot - Instalador sellado";
            ClientSize = new Size(640, 600);
            MinimumSize = new Size(656, 639);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Bg;
            ForeColor = Ink;
            Font = new Font("Segoe UI", 9f);
            BuildHeader();
            BuildStep1();
            BuildStep2();
            Load += delegate { if (!_justUpdated) CheckUpdates(); };
        }

        void BuildHeader()
        {
            Panel header = new Panel();
            header.Dock = DockStyle.Top;
            header.Height = 82;
            header.BackColor = Card;
            Controls.Add(header);

            Label title = new Label();
            title.Text = "PISTON BOT";
            title.Font = new Font("Segoe UI", 20f, FontStyle.Bold);
            title.ForeColor = Ink;
            title.AutoSize = true;
            title.Location = new Point(26, 14);
            header.Controls.Add(title);

            Label sub = new Label();
            sub.Text = "Instalador sellado · v" + Program.Build + " · serie, registro y actualizaciones en línea";
            sub.Font = new Font("Segoe UI", 8.5f);
            sub.ForeColor = Muted;
            sub.AutoSize = true;
            sub.Location = new Point(29, 52);
            header.Controls.Add(sub);

            Label accent = new Label();
            accent.BackColor = Neon;
            accent.Location = new Point(0, 0);
            accent.Size = new Size(640, 3);
            accent.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            header.Controls.Add(accent);
        }

        void BuildStep1()
        {
            _step1 = new Panel();
            _step1.Dock = DockStyle.Fill;
            _step1.BackColor = Bg;
            Controls.Add(_step1);
            _step1.BringToFront();

            Label lead = MakeLabel(_step1, "Paso 1 · Tus datos", 24, 16, 12f, FontStyle.Bold, Ink);
            MakeLabel(_step1, "Registramos tu instalación con correo y WhatsApp. Después escaneas el QR y tu bot queda activo.", 26, 46, 9f, FontStyle.Regular, Muted);

            MakeLabel(_step1, "Correo", 26, 82, 9f, FontStyle.Regular, Muted);
            _email = MakeInput(_step1, 26, 102, 575);

            MakeLabel(_step1, "WhatsApp / celular (ej. 51930640071)", 26, 142, 9f, FontStyle.Regular, Muted);
            _phone = MakeInput(_step1, 26, 162, 575);

            MakeLabel(_step1, "Plan", 26, 202, 9f, FontStyle.Regular, Muted);
            _plan = new ComboBox();
            _plan.DropDownStyle = ComboBoxStyle.DropDownList;
            _plan.Items.AddRange(new object[] { "Plan 1", "Plan 2", "Plan 3" });
            _plan.SelectedIndex = 1;
            _plan.Location = new Point(26, 222);
            _plan.Size = new Size(220, 26);
            _plan.BackColor = Color.FromArgb(11, 36, 32);
            _plan.ForeColor = Ink;
            _plan.FlatStyle = FlatStyle.Flat;
            _step1.Controls.Add(_plan);

            _install = new Button();
            _install.Text = "Instalar Piston Bot";
            _install.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            _install.BackColor = Neon;
            _install.ForeColor = Color.FromArgb(4, 26, 19);
            _install.FlatStyle = FlatStyle.Flat;
            _install.FlatAppearance.BorderSize = 0;
            _install.Location = new Point(26, 266);
            _install.Size = new Size(230, 40);
            _install.Cursor = Cursors.Hand;
            _install.Click += delegate { StartInstall(); };
            _step1.Controls.Add(_install);

            _progress = new ProgressBar();
            _progress.Location = new Point(26, 320);
            _progress.Size = new Size(575, 8);
            _progress.Style = ProgressBarStyle.Blocks;
            _progress.MarqueeAnimationSpeed = 0;
            _step1.Controls.Add(_progress);

            _log = new TextBox();
            _log.Location = new Point(26, 340);
            _log.Size = new Size(575, 190);
            _log.Multiline = true;
            _log.ReadOnly = true;
            _log.ScrollBars = ScrollBars.Vertical;
            _log.BackColor = Color.FromArgb(5, 9, 8);
            _log.ForeColor = Color.FromArgb(200, 230, 210);
            _log.BorderStyle = BorderStyle.FixedSingle;
            _log.Font = new Font("Consolas", 8.5f);
            _log.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Bottom;
            _step1.Controls.Add(_log);

            _status = MakeLabel(_step1, "", 26, 540, 9f, FontStyle.Regular, Muted);
            _status.AutoSize = false;
            _status.Size = new Size(575, 22);
            _status.Anchor = AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Bottom;

            AppendLog("Piston Bot · instalador gráfico listo.");
            AppendLog("Se descargará la última versión del instalador desde pistonquarks.store.");
        }

        void BuildStep2()
        {
            _step2 = new Panel();
            _step2.Dock = DockStyle.Fill;
            _step2.BackColor = Bg;
            _step2.Visible = false;
            Controls.Add(_step2);

            Label ok = MakeLabel(_step2, "Instalación completa", 26, 20, 14f, FontStyle.Bold, Neon);
            MakeLabel(_step2, "Tu serie de instalación:", 26, 58, 9f, FontStyle.Regular, Muted);
            _serial = MakeLabel(_step2, "Se asigna al registrar", 26, 78, 12f, FontStyle.Bold, Ink);
            _instanceInfo = MakeLabel(_step2, "", 26, 104, 8.5f, FontStyle.Regular, Muted);

            Label qrTitle = MakeLabel(_step2, "Paso 2 · Vincula tu WhatsApp", 26, 124, 12f, FontStyle.Bold, Ink);
            Label qrText = MakeLabel(_step2, "Se abrió tu panel local. Entra a la sección Cuenta y escanea el QR de WhatsApp con tu celular. Si el panel aún no está abierto, usa el botón de abajo.", 26, 154, 9f, FontStyle.Regular, Muted);
            qrText.AutoSize = false;
            qrText.Size = new Size(575, 50);

            _openPanel = new Button();
            _openPanel.Text = "Abrir panel y escanear QR";
            _openPanel.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            _openPanel.BackColor = Cyan;
            _openPanel.ForeColor = Color.FromArgb(3, 24, 29);
            _openPanel.FlatStyle = FlatStyle.Flat;
            _openPanel.FlatAppearance.BorderSize = 0;
            _openPanel.Location = new Point(26, 220);
            _openPanel.Size = new Size(260, 42);
            _openPanel.Cursor = Cursors.Hand;
            _openPanel.Click += delegate
            {
                try { Process.Start("http://127.0.0.1:" + _panelPort + "/mi-panel#panel-cuenta"); }
                catch (Exception ex) { MessageBox.Show(this, "No se pudo abrir el panel: " + ex.Message, "Piston Bot", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
            };
            _step2.Controls.Add(_openPanel);

            Button close = new Button();
            close.Text = "Finalizar";
            close.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            close.BackColor = Color.FromArgb(20, 36, 31);
            close.ForeColor = Ink;
            close.FlatStyle = FlatStyle.Flat;
            close.FlatAppearance.BorderSize = 0;
            close.Location = new Point(301, 220);
            close.Size = new Size(150, 42);
            close.Cursor = Cursors.Hand;
            close.Click += delegate { Close(); };
            _step2.Controls.Add(close);

            Label upd = MakeLabel(_step2, "Tu instalación recibe actualizaciones: hay un acceso 'Actualizar PistonBot' en el escritorio y el instalador se actualiza solo. También puedes instalar el panel como app (PWA) desde el navegador.", 26, 290, 8.5f, FontStyle.Regular, Muted);
            upd.AutoSize = false;
            upd.Size = new Size(575, 54);
        }

        static Label MakeLabel(Control parent, string text, int x, int y, float size, FontStyle style, Color color)
        {
            Label l = new Label();
            l.Text = text;
            l.AutoSize = true;
            l.Location = new Point(x, y);
            l.Font = new Font("Segoe UI", size, style);
            l.ForeColor = color;
            parent.Controls.Add(l);
            return l;
        }

        static TextBox MakeInput(Control parent, int x, int y, int w)
        {
            TextBox t = new TextBox();
            t.Location = new Point(x, y);
            t.Size = new Size(w, 26);
            t.BackColor = Color.FromArgb(11, 36, 32);
            t.ForeColor = Ink;
            t.BorderStyle = BorderStyle.FixedSingle;
            t.Font = new Font("Segoe UI", 10f);
            parent.Controls.Add(t);
            return t;
        }

        void AppendLog(string line)
        {
            if (_log.IsDisposed) return;
            if (_log.InvokeRequired)
            {
                _log.BeginInvoke(new Action<string>(AppendLog), new object[] { line });
                return;
            }
            _log.AppendText(line + Environment.NewLine);
        }

        void SetStatus(string text, bool error)
        {
            if (_status.InvokeRequired)
            {
                _status.BeginInvoke(new Action<string, bool>(SetStatus), new object[] { text, error });
                return;
            }
            _status.Text = text;
            _status.ForeColor = error ? Color.FromArgb(252, 165, 165) : Muted;
        }

        void CheckUpdates()
        {
            Thread t = new Thread(delegate()
            {
                try
                {
                    using (WebClient wc = new WebClient())
                    {
                        wc.Headers["User-Agent"] = "PistonBotInstaller/" + Program.Build;
                        string json = wc.DownloadString(Program.ManifestUrl);
                        Match mv = Regex.Match(json, "\"version\"\\s*:\\s*\"([^\"]+)\"");
                        Match mu = Regex.Match(json, "\"url\"\\s*:\\s*\"([^\"]+)\"");
                        if (!mv.Success || !mu.Success) return;
                        string remote = mv.Groups[1].Value.Trim();
                        if (CompareVersions(remote, Program.Build) <= 0) return;
                        string url = mu.Groups[1].Value.Trim();
                        BeginInvoke(new Action(delegate
                        {
                            DialogResult r = MessageBox.Show(this,
                                "Hay una versión nueva del instalador (" + remote + "). ¿Actualizar ahora?",
                                "Piston Bot", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
                            if (r == DialogResult.Yes) SelfUpdate(url);
                        }));
                    }
                }
                catch { }
            });
            t.IsBackground = true;
            t.Start();
        }

        static int CompareVersions(string a, string b)
        {
            string[] pa = a.Split('.');
            string[] pb = b.Split('.');
            int n = Math.Max(pa.Length, pb.Length);
            for (int i = 0; i < n; i++)
            {
                int na = 0, nb = 0;
                if (i < pa.Length) int.TryParse(pa[i], out na);
                if (i < pb.Length) int.TryParse(pb[i], out nb);
                if (na != nb) return na - nb;
            }
            return 0;
        }

        void SelfUpdate(string url)
        {
            try
            {
                string tmp = Path.Combine(Path.GetTempPath(), "PistonBotSetup-" + DateTime.Now.Ticks + ".exe");
                using (WebClient wc = new WebClient())
                {
                    wc.Headers["User-Agent"] = "PistonBotInstaller/" + Program.Build;
                    wc.DownloadFile(url, tmp);
                }
                Process.Start(tmp, "--updated");
                Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "No se pudo actualizar: " + ex.Message, "Piston Bot", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        void StartInstall()
        {
            if (_running) return;
            string email = _email.Text.Trim().ToLowerInvariant();
            string phone = _phone.Text.Trim();
            if (email.IndexOf('@') < 1 || email.IndexOf('.') < 0)
            {
                SetStatus("Escribe un correo válido.", true);
                return;
            }
            if (phone.Replace(" ", "").Length < 6)
            {
                SetStatus("Escribe tu número de WhatsApp.", true);
                return;
            }
            _running = true;
            _install.Enabled = false;
            _email.Enabled = false;
            _phone.Enabled = false;
            _plan.Enabled = false;
            _progress.Style = ProgressBarStyle.Marquee;
            _progress.MarqueeAnimationSpeed = 40;
            SetStatus("Instalando... no cierres esta ventana.", false);
            string plan = Convert.ToString(_plan.SelectedItem);

            Thread t = new Thread(delegate() { RunInstall(email, phone, plan); });
            t.IsBackground = true;
            t.Start();
        }

        void RunInstall(string email, string phone, string plan)
        {
            int exitCode = -1;
            try
            {
                string setupDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PistonBot", "setup");
                Directory.CreateDirectory(setupDir);
                string ps1 = Path.Combine(setupDir, "install-piston-bot.ps1");
                string zip = Path.Combine(setupDir, "motor-conversacional.zip");

                bool gotOnline = false;
                try
                {
                    using (WebClient wc = new WebClient())
                    {
                        wc.Headers["User-Agent"] = "PistonBotInstaller/" + Program.Build;
                        wc.DownloadFile(Program.Base + "install-piston-bot.ps1", ps1);
                    }
                    gotOnline = true;
                    AppendLog("Instalador descargado desde pistonquarks.store (versión en línea).");
                }
                catch (Exception ex)
                {
                    AppendLog("Aviso: sin conexión al servidor (" + ex.Message + "). Uso el instalador incluido en este EXE.");
                }
                if (!gotOnline)
                {
                    using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("InstallerScript.ps1"))
                    {
                        if (s == null) throw new Exception("El EXE no contiene el instalador incluido.");
                        using (FileStream f = File.Create(ps1)) s.CopyTo(f);
                    }
                }

                if (!File.Exists(zip))
                {
                    try
                    {
                        AppendLog("Descargando motor conversacional...");
                        using (WebClient wc = new WebClient())
                        {
                            wc.Headers["User-Agent"] = "PistonBotInstaller/" + Program.Build;
                            wc.DownloadFile(Program.Base + "motor-conversacional.zip", zip);
                        }
                        AppendLog("Motor descargado.");
                    }
                    catch (Exception ex)
                    {
                        AppendLog("Aviso: no se pudo descargar el motor (" + ex.Message + "). Uso el motor incluido en este EXE.");
                        try
                        {
                            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("MotorConversacional.zip"))
                            {
                                if (s != null)
                                {
                                    using (FileStream f = File.Create(zip)) s.CopyTo(f);
                                    AppendLog("Motor incluido extraído del EXE.");
                                }
                                else AppendLog("Aviso: este EXE no trae motor incluido; se intentará desde el repositorio.");
                            }
                        }
                        catch (Exception ex2) { AppendLog("Aviso: no se pudo extraer el motor incluido: " + ex2.Message); }
                    }
                }

                string planNum = plan.Replace("Plan ", "").Trim();
                string last4 = phone.Length >= 4 ? phone.Substring(phone.Length - 4) : phone;
                string instanceName = "plan" + planNum + "-" + last4;
                ProcessStartInfo psi = new ProcessStartInfo("powershell.exe",
                    "-NoProfile -ExecutionPolicy Bypass -File \"" + ps1 + "\" -Email \"" + email.Replace("\"", "") + "\" -Phone \"" + phone.Replace("\"", "") + "\" -Plan \"" + plan + "\" -InstanceName \"" + instanceName + "\"");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.WorkingDirectory = setupDir;

                using (Process p = new Process())
                {
                    p.StartInfo = psi;
                    p.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) { if (e.Data != null) AppendLog(e.Data); };
                    p.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) { if (e.Data != null) AppendLog("[error] " + e.Data); };
                    p.Start();
                    p.BeginOutputReadLine();
                    p.BeginErrorReadLine();
                    p.WaitForExit();
                    exitCode = p.ExitCode;
                }
            }
            catch (Exception ex)
            {
                AppendLog("ERROR: " + ex.Message);
            }
            BeginInvoke(new Action<int>(delegate(int code) { FinishInstall(code); }), new object[] { exitCode });
        }

        void FinishInstall(int exitCode)
        {
            _running = false;
            _progress.MarqueeAnimationSpeed = 0;
            _progress.Style = ProgressBarStyle.Blocks;
            if (exitCode == 0)
            {
                SetStatus("Instalación terminada.", false);
                _serial.Text = ReadLastInstance("serial", "Se asigna al registrar");
                _panelPort = ReadLastInstance("port", "2016");
                _instanceInfo.Text = "Instancia " + ReadLastInstance("slug", "principal") + " · puerto " + _panelPort;
                _step1.Visible = false;
                _step2.Visible = true;
                _step2.BringToFront();
            }
            else
            {
                _install.Enabled = true;
                _email.Enabled = true;
                _phone.Enabled = true;
                _plan.Enabled = true;
                SetStatus("La instalación terminó con código " + exitCode + ". Revisa el registro o vuelve a intentar.", true);
            }
        }

        static string ReadLastInstance(string field, string fallback)
        {
            try
            {
                string f = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PistonBot", "last-instance.json");
                if (!File.Exists(f)) return fallback;
                string raw = File.ReadAllText(f);
                Match m = Regex.Match(raw, "\"" + field + "\"\\s*:\\s*\"?([^\",}]+)\"?");
                return m.Success ? m.Groups[1].Value.Trim() : fallback;
            }
            catch { return fallback; }
        }
    }
}
