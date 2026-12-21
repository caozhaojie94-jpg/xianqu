using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace XianQu
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            AppDomain.CurrentDomain.AssemblyResolve += Bootstrap.ResolveAssembly;
            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Bootstrap.Run();
            }
            catch (Exception ex)
            {
                LogFatal(ex);
                MessageBox.Show(
                    "闲趣启动失败。\n\n" + ex.Message,
                    "闲趣",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            }
        }

        private static void LogFatal(Exception ex)
        {
            string text = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + Environment.NewLine + ex;
            string[] candidates = new string[]
            {
                Path.Combine(Path.GetTempPath(), "XianQu-startup-error.txt"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "XianQu-startup-error.txt"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "XianQu-startup-error.txt")
            };

            foreach (string path in candidates)
            {
                try
                {
                    if (string.IsNullOrEmpty(path))
                    {
                        continue;
                    }
                    File.WriteAllText(path, text, new UTF8Encoding(false));
                    return;
                }
                catch
                {
                    // Try the next writable location.
                }
            }
        }
    }

    internal static class AppPaths
    {
        public static string GetDataDirectory()
        {
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[]
            {
                string.IsNullOrEmpty(localAppData) ? null : Path.Combine(localAppData, "XianQu"),
                Path.Combine(Path.GetTempPath(), "XianQu"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "XianQuData")
            };

            Exception lastError = null;
            foreach (string candidate in candidates)
            {
                if (string.IsNullOrEmpty(candidate))
                {
                    continue;
                }

                try
                {
                    Directory.CreateDirectory(candidate);
                    string probe = Path.Combine(candidate, ".write-test");
                    File.WriteAllText(probe, "ok", new UTF8Encoding(false));
                    File.Delete(probe);
                    return candidate;
                }
                catch (Exception ex)
                {
                    lastError = ex;
                }
            }

            throw new InvalidOperationException(
                "无法创建本地数据目录。请将游戏放到有写入权限的文件夹后重试。",
                lastError);
        }
    }

    internal static class Bootstrap
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetDllDirectory(string path);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr LoadLibrary(string path);

        public static void Run()
        {
            string dataDir = AppPaths.GetDataDirectory();
            string runtimeDir = PrepareNativeRuntime(dataDir);
            SetDllDirectory(runtimeDir);

            string loaderPath = Path.Combine(runtimeDir, "WebView2Loader.dll");
            IntPtr loader = LoadLibrary(loaderPath);
            if (loader == IntPtr.Zero)
            {
                throw new InvalidOperationException("WebView2 组件加载失败：WebView2Loader.dll");
            }

            Application.Run(new MainForm());
        }

        private static string PrepareNativeRuntime(string dataDir)
        {
            Assembly assembly = Assembly.GetExecutingAssembly();
            using (Stream stream = assembly.GetManifestResourceStream("webview-loader"))
            {
                if (stream == null)
                {
                    // Folder-based build: WebView2Loader.dll sits next to the exe.
                    return AppDomain.CurrentDomain.BaseDirectory;
                }

                string runtimeDir = Path.Combine(dataDir, "runtime");
                Directory.CreateDirectory(runtimeDir);
                string target = Path.Combine(runtimeDir, "WebView2Loader.dll");
                byte[] bytes = ReadAllBytes(stream);

                bool needsWrite = true;
                if (File.Exists(target))
                {
                    try
                    {
                        byte[] existing = File.ReadAllBytes(target);
                        if (existing.Length == bytes.Length)
                        {
                            needsWrite = false;
                            for (int i = 0; i < bytes.Length; i += 1)
                            {
                                if (existing[i] != bytes[i])
                                {
                                    needsWrite = true;
                                    break;
                                }
                            }
                        }
                    }
                    catch
                    {
                        needsWrite = true;
                    }
                }

                if (needsWrite)
                {
                    File.WriteAllBytes(target, bytes);
                }
                return runtimeDir;
            }
        }

        public static Assembly ResolveAssembly(object sender, ResolveEventArgs args)
        {
            string name = new AssemblyName(args.Name).Name;
            string resource = null;
            if (name == "Microsoft.Web.WebView2.Core")
            {
                resource = "webview-core";
            }
            else if (name == "Microsoft.Web.WebView2.WinForms")
            {
                resource = "webview-winforms";
            }

            if (resource == null)
            {
                return null;
            }

            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
            {
                if (stream == null)
                {
                    return null;
                }
                return Assembly.Load(ReadAllBytes(stream));
            }
        }

        private static byte[] ReadAllBytes(Stream stream)
        {
            using (MemoryStream memory = new MemoryStream())
            {
                byte[] buffer = new byte[81920];
                int read;
                while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
                {
                    memory.Write(buffer, 0, read);
                }
                return memory.ToArray();
            }
        }
    }

    internal sealed class HotkeyWindow : NativeWindow, IDisposable
    {
        private const int HotkeyId = 0x5848;
        private const int WmHotkey = 0x0312;
        private const uint ModControl = 0x0002;
        private const uint ModShift = 0x0004;
        private const uint ModNoRepeat = 0x4000;

        private readonly Action callback;
        private bool registered;

        public HotkeyWindow(Action callback)
        {
            this.callback = callback;
            try
            {
                CreateHandle(new CreateParams
                {
                    Caption = "XianQuHotkey",
                    Parent = new IntPtr(-3)
                });
            }
            catch
            {
                registered = false;
                return;
            }

            try
            {
                registered = RegisterHotKey(
                    Handle,
                    HotkeyId,
                    ModControl | ModShift | ModNoRepeat,
                    0x48);
            }
            catch
            {
                registered = false;
            }
        }

        public bool Registered
        {
            get { return registered; }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WmHotkey && m.WParam.ToInt32() == HotkeyId)
            {
                callback();
                return;
            }
            base.WndProc(ref m);
        }

        public void Dispose()
        {
            if (registered)
            {
                try
                {
                    UnregisterHotKey(Handle, HotkeyId);
                }
                catch
                {
                    // Ignore teardown races.
                }
                registered = false;
            }
            DestroyHandle();
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RegisterHotKey(IntPtr hwnd, int id, uint modifiers, uint key);

        [DllImport("user32.dll")]
        private static extern bool UnregisterHotKey(IntPtr hwnd, int id);
    }

    internal sealed class MainForm : Form
    {
        private const string VirtualHost = "xianqu.local";
        private const string AppUrl = "https://xianqu.local/app.html";
        private const string StateFileName = "window.txt";

        private readonly WebView2 webView;
        private readonly string appDataDir;
        private readonly string stateFile;
        private readonly NotifyIcon trayIcon;
        private readonly ContextMenuStrip trayMenu;
        private readonly HotkeyWindow hotkeyWindow;
        private Icon appIcon;
        private bool coreReady;
        private bool hiddenToTray;
        private bool? lastWindowHidden;
        private bool trayHintShown;
        private FormWindowState stateBeforeHide = FormWindowState.Normal;

        public MainForm()
        {
            bool dark = IsSystemDark();

            Text = "闲趣";
            Name = "XianQuMainForm";
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = dark ? Color.FromArgb(26, 26, 29) : Color.FromArgb(238, 241, 246);
            KeyPreview = true;
            DoubleBuffered = true;

            float dpiScale = GetDpiScale();
            Rectangle workArea = GetWorkingArea();
            Size cssSize = ChooseInitialCssSize(workArea, dpiScale);
            int minCssWidth = Math.Min(900, cssSize.Width);
            int minCssHeight = Math.Min(600, cssSize.Height);
            MinimumSize = ScaleSize(minCssWidth, minCssHeight, dpiScale);
            ClientSize = ScaleSize(cssSize.Width, cssSize.Height, dpiScale);

            try
            {
                appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                Icon = appIcon;
            }
            catch
            {
                // The embedded executable icon is optional at runtime.
            }

            appDataDir = AppPaths.GetDataDirectory();
            stateFile = Path.Combine(appDataDir, StateFileName);
            RestoreWindowBounds();

            trayMenu = new ContextMenuStrip();
            trayMenu.Items.Add("恢复闲趣", null, TrayMenuRestore_Click);
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add("退出", null, TrayMenuExit_Click);

            trayIcon = new NotifyIcon();
            trayIcon.Icon = appIcon != null ? appIcon : SystemIcons.Application;
            trayIcon.Text = "闲趣 · 快速收起";
            trayIcon.Visible = false;
            trayIcon.ContextMenuStrip = trayMenu;
            trayIcon.DoubleClick += TrayIcon_DoubleClick;
            trayIcon.Click += TrayIcon_DoubleClick;
            trayIcon.BalloonTipClicked += TrayIcon_BalloonTipClicked;

            hotkeyWindow = new HotkeyWindow(ToggleTray);

            webView = new WebView2();
            webView.Dock = DockStyle.Fill;
            webView.DefaultBackgroundColor = BackColor;
            webView.AllowExternalDrop = false;
            webView.ZoomFactor = 1.0;
            webView.CreationProperties = new CoreWebView2CreationProperties
            {
                UserDataFolder = Path.Combine(appDataDir, "WebView2")
            };
            Controls.Add(webView);

            Load += MainForm_Load;
            Resize += WindowVisibilityChanged;
            VisibleChanged += WindowVisibilityChanged;
            FormClosing += MainForm_FormClosing;
        }

        private static Size ChooseInitialCssSize(Rectangle workArea, float dpiScale)
        {
            int availableWidth = (int)(workArea.Width / Math.Max(1.0f, dpiScale));
            int availableHeight = (int)(workArea.Height / Math.Max(1.0f, dpiScale));
            int width = Math.Min(1240, Math.Max(760, availableWidth - 32));
            int height = Math.Min(820, Math.Max(540, availableHeight - 48));
            return new Size(width, height);
        }

        private static Size ScaleSize(int width, int height, float dpiScale)
        {
            float safeScale = Math.Max(1.0f, dpiScale);
            return new Size(
                Math.Max(1, (int)Math.Round(width * safeScale)),
                Math.Max(1, (int)Math.Round(height * safeScale)));
        }

        private static float GetDpiScale()
        {
            try
            {
                uint dpi = GetDpiForSystem();
                if (dpi >= 96)
                {
                    return dpi / 96.0f;
                }
            }
            catch
            {
                // Older Windows versions do not expose GetDpiForSystem.
            }

            try
            {
                using (Graphics graphics = Graphics.FromHwnd(IntPtr.Zero))
                {
                    return Math.Max(1.0f, graphics.DpiX / 96.0f);
                }
            }
            catch
            {
                return 1.0f;
            }
        }

        private static Rectangle GetWorkingArea()
        {
            Screen screen = Screen.PrimaryScreen;
            if (screen != null)
            {
                return screen.WorkingArea;
            }

            return new Rectangle(0, 0, 1920, 1040);
        }

        private static bool IsSystemDark()
        {
            try
            {
                object value = Registry.GetValue(
                    @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                    "AppsUseLightTheme",
                    1);
                return value != null && Convert.ToInt32(value) == 0;
            }
            catch
            {
                return false;
            }
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll")]
        private static extern uint GetDpiForSystem();

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            if (IsSystemDark())
            {
                int enabled = 1;
                // Windows 10 2004+ uses attribute 20; older builds use 19.
                if (DwmSetWindowAttribute(Handle, 20, ref enabled, sizeof(int)) != 0)
                {
                    DwmSetWindowAttribute(Handle, 19, ref enabled, sizeof(int));
                }
            }
        }

        private async void MainForm_Load(object sender, EventArgs e)
        {
            try
            {
                await webView.EnsureCoreWebView2Async(null);
            }
            catch (Exception ex)
            {
                ShowStartupError(ex);
                return;
            }

            try
            {
                ConfigureWebView();
                coreReady = true;
            }
            catch (Exception ex)
            {
                ShowStartupError(ex);
            }
        }

        private void ConfigureWebView()
        {
            CoreWebView2 core = webView.CoreWebView2;
            CoreWebView2Settings settings = core.Settings;

            settings.AreDefaultContextMenusEnabled = false;
            settings.AreDevToolsEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsZoomControlEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsSwipeNavigationEnabled = false;
            settings.IsPasswordAutosaveEnabled = false;
            settings.IsGeneralAutofillEnabled = false;
            settings.IsBuiltInErrorPageEnabled = false;
            settings.IsWebMessageEnabled = true;

            core.NavigationStarting += Core_NavigationStarting;
            core.NavigationCompleted += Core_NavigationCompleted;
            core.NewWindowRequested += Core_NewWindowRequested;
            core.DownloadStarting += Core_DownloadStarting;
            core.PermissionRequested += Core_PermissionRequested;
            core.WebMessageReceived += Core_WebMessageReceived;

            string webFolder = PrepareWebFiles();
            core.SetVirtualHostNameToFolderMapping(
                VirtualHost,
                webFolder,
                CoreWebView2HostResourceAccessKind.Allow);
            webView.Source = new Uri(AppUrl);
        }

        private string PrepareWebFiles()
        {
            string html = ReadEmbeddedHtml();
            string webFolder = Path.Combine(appDataDir, "web");
            Directory.CreateDirectory(webFolder);
            string indexPath = Path.Combine(webFolder, "app.html");

            bool needsWrite = true;
            if (File.Exists(indexPath))
            {
                try
                {
                    needsWrite = File.ReadAllText(indexPath, Encoding.UTF8) != html;
                }
                catch
                {
                    needsWrite = true;
                }
            }

            if (needsWrite)
            {
                File.WriteAllText(indexPath, html, new UTF8Encoding(false));
            }

            return webFolder;
        }

        private static string ReadEmbeddedHtml()
        {
            Assembly assembly = Assembly.GetExecutingAssembly();
            using (Stream stream = assembly.GetManifestResourceStream("app.html"))
            {
                if (stream == null)
                {
                    throw new InvalidOperationException("内置游戏页面缺失。");
                }

                using (StreamReader reader = new StreamReader(stream, Encoding.UTF8, true))
                {
                    return reader.ReadToEnd();
                }
            }
        }

        private void Core_NavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            if (e.Uri.StartsWith("https://" + VirtualHost + "/", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }
            e.Cancel = true;
        }

        private void Core_NavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (!e.IsSuccess)
            {
                MessageBox.Show(
                    this,
                    "游戏界面加载失败，请重新启动闲趣。",
                    "闲趣",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning);
                return;
            }
            lastWindowHidden = null;
            WindowVisibilityChanged(this, EventArgs.Empty);
            webView.Focus();
        }

        private void WindowVisibilityChanged(object sender, EventArgs e)
        {
            if (!coreReady || Disposing || IsDisposed || webView.IsDisposed) return;
            bool hidden = hiddenToTray || !Visible || WindowState == FormWindowState.Minimized;
            if (lastWindowHidden == hidden) return;
            try
            {
                webView.CoreWebView2.PostWebMessageAsString(hidden ? "window-hidden" : "window-shown");
                lastWindowHidden = hidden;
            }
            catch (InvalidOperationException)
            {
                // 页面启动或重载期间由 NavigationCompleted 重新同步。
                lastWindowHidden = null;
            }
        }

        private void Core_NewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
        }

        private void Core_DownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            e.Cancel = true;
        }

        private void Core_PermissionRequested(object sender, CoreWebView2PermissionRequestedEventArgs e)
        {
            e.State = CoreWebView2PermissionState.Deny;
        }

        private void Core_WebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string message;
            try
            {
                message = e.TryGetWebMessageAsString();
            }
            catch
            {
                return;
            }

            if (message == "hide")
            {
                BeginInvoke(new Action(HideToTray));
            }
        }

        private void ToggleTray()
        {
            if (hiddenToTray)
            {
                RestoreFromTray();
            }
            else
            {
                HideToTray();
            }
        }

        private void HideToTray()
        {
            if (hiddenToTray || IsDisposed)
            {
                return;
            }

            stateBeforeHide = WindowState;
            hiddenToTray = true;
            Hide();
            trayIcon.Visible = true;
            if (!trayHintShown)
            {
                trayHintShown = true;
                try
                {
                    trayIcon.ShowBalloonTip(
                        1800,
                        "闲趣已收起",
                        "按 Ctrl + Shift + H 或单击右下角图标恢复",
                        ToolTipIcon.None);
                }
                catch
                {
                    // Notification balloons are optional.
                }
            }
        }

        private void RestoreFromTray()
        {
            if (!hiddenToTray)
            {
                if (WindowState == FormWindowState.Minimized)
                {
                    WindowState = FormWindowState.Normal;
                }
                Activate();
                return;
            }

            hiddenToTray = false;
            trayIcon.Visible = false;
            Show();
            WindowState = stateBeforeHide == FormWindowState.Minimized
                ? FormWindowState.Normal
                : stateBeforeHide;
            Activate();
            BringToFront();
            webView.Focus();
        }

        private void TrayIcon_DoubleClick(object sender, EventArgs e)
        {
            RestoreFromTray();
        }

        private void TrayIcon_BalloonTipClicked(object sender, EventArgs e)
        {
            RestoreFromTray();
        }

        private void TrayMenuRestore_Click(object sender, EventArgs e)
        {
            RestoreFromTray();
        }

        private void TrayMenuExit_Click(object sender, EventArgs e)
        {
            Close();
        }

        private void ShowStartupError(Exception ex)
        {
            MessageBox.Show(
                this,
                "闲趣需要 Microsoft Edge WebView2 Runtime 才能运行。\n\n" +
                "Windows 10 / 11 通常已经自带该组件。如果当前电脑缺失，" +
                "请安装 Microsoft Edge WebView2 Runtime 后再试。\n\n" +
                "详细信息：" + ex.Message,
                "无法启动闲趣",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }

        private void RestoreWindowBounds()
        {
            try
            {
                if (!File.Exists(stateFile))
                {
                    return;
                }

                string[] parts = File.ReadAllText(stateFile, Encoding.UTF8).Split(',');
                if (parts.Length != 4)
                {
                    return;
                }

                int x;
                int y;
                int width;
                int height;
                if (!int.TryParse(parts[0], out x) ||
                    !int.TryParse(parts[1], out y) ||
                    !int.TryParse(parts[2], out width) ||
                    !int.TryParse(parts[3], out height))
                {
                    return;
                }

                if (width < MinimumSize.Width || height < MinimumSize.Height)
                {
                    return;
                }

                Rectangle saved = new Rectangle(x, y, width, height);
                foreach (Screen screen in Screen.AllScreens)
                {
                    if (screen.WorkingArea.IntersectsWith(saved))
                    {
                        StartPosition = FormStartPosition.Manual;
                        Bounds = saved;
                        return;
                    }
                }
            }
            catch
            {
                // A corrupt window state should never prevent the game from opening.
            }
        }

        private void SaveWindowBounds()
        {
            try
            {
                Rectangle bounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                if (bounds.Width < MinimumSize.Width || bounds.Height < MinimumSize.Height)
                {
                    return;
                }

                File.WriteAllText(
                    stateFile,
                    bounds.X + "," + bounds.Y + "," + bounds.Width + "," + bounds.Height,
                    new UTF8Encoding(false));
            }
            catch
            {
                // Window preference persistence is optional.
            }
        }

        private void MainForm_FormClosing(object sender, FormClosingEventArgs e)
        {
            Resize -= WindowVisibilityChanged;
            VisibleChanged -= WindowVisibilityChanged;
            SaveWindowBounds();

            try
            {
                hotkeyWindow.Dispose();
            }
            catch
            {
                // Ignore teardown races.
            }

            try
            {
                trayIcon.Visible = false;
                trayIcon.Dispose();
                trayMenu.Dispose();
            }
            catch
            {
                // Tray cleanup must never block closing.
            }

            if (coreReady && webView.CoreWebView2 != null)
            {
                try
                {
                    webView.CoreWebView2.NavigationCompleted -= Core_NavigationCompleted;
                    webView.CoreWebView2.WebMessageReceived -= Core_WebMessageReceived;
                }
                catch
                {
                    // Ignore teardown races.
                }
            }
        }
    }
}
