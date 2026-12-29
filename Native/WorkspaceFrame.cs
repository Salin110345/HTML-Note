using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace HtmlNotes
{
    // Keep WS_CAPTION, WS_THICKFRAME, WS_SYSMENU and both caption-box flags.
    // The shell still handles its own resize loop, drag-to-restore, snap and
    // keyboard commands. Only the non-client layout and paint are replaced.
    internal sealed partial class WorkspaceWindow
    {
        private const int WM_GETMINMAXINFO = 0x0024, WM_NCCALCSIZE = 0x0083,
            WM_NCHITTEST = 0x0084, WM_NCPAINT = 0x0085, WM_NCACTIVATE = 0x0086,
            WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCLIENT = 1, HTCAPTION = 2, HTLEFT = 10, HTRIGHT = 11,
            HTTOP = 12, HTTOPLEFT = 13, HTTOPRIGHT = 14, HTBOTTOM = 15,
            HTBOTTOMLEFT = 16, HTBOTTOMRIGHT = 17;
        private const int DWMWA_BORDER_COLOR = 34;
        private Color frameColor;
        private bool wasMaximized;
        private Point? captionStart;

        [StructLayout(LayoutKind.Sequential)]
        private struct MinMaxInfo
        {
            internal Point Reserved, MaxSize, MaxPosition, MinTrackSize, MaxTrackSize;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct NativeRect
        {
            internal int Left, Top, Right, Bottom;
        }

        [DllImport("user32.dll")]
        private static extern bool IsZoomed(IntPtr hwnd);
        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref uint value, int size);

        protected override void OnHandleCreated(EventArgs args)
        {
            base.OnHandleCreated(args);
            // On Win11 suppress the extra DWM outline. Earlier systems ignore
            // the unsupported attribute and use the same client-side frame.
            uint none = 0xFFFFFFFE;
            try { DwmSetWindowAttribute(Handle, DWMWA_BORDER_COLOR, ref none, sizeof(uint)); }
            catch (DllNotFoundException) { }
            catch (EntryPointNotFoundException) { }
        }

        private void UpdateFrame()
        {
            if (Disposing || IsDisposed || WindowState == FormWindowState.Minimized) return;
            bool maximized = WindowState == FormWindowState.Maximized;
            // A WebView is a child HWND. Keep the invisible resize target on the
            // form itself so that the renderer cannot consume WM_NCHITTEST.
            int edge = maximized ? 0 : Math.Max(4, (int)Math.Round(4.0 * DeviceDpi / 96));
            if (Padding.All != edge) Padding = new Padding(edge);
            if (wasMaximized == maximized) return;
            wasMaximized = maximized;
            maximizeButton.Text = maximized ? "❐" : "□";
            maximizeButton.AccessibleName = maximized ? "还原" : "最大化";
            tips.SetToolTip(maximizeButton, maximizeButton.AccessibleName);
            PublishWorkspace();
        }

        private void ToggleMaximized()
        {
            WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
        }

        private void NativeCaptionDown(object sender, MouseEventArgs args)
        {
            captionStart = null;
            if (args.Button != MouseButtons.Left || decidingClose) return;
            if (args.Clicks > 1) ToggleMaximized();
            else captionStart = Cursor.Position;
        }

        private void NativeCaptionMove(object sender, MouseEventArgs args)
        {
            if (!captionStart.HasValue || args.Button != MouseButtons.Left || decidingClose) return;
            Point start = captionStart.Value, now = Cursor.Position;
            var threshold = SystemInformation.DragSize;
            if (Math.Abs(now.X - start.X) < threshold.Width && Math.Abs(now.Y - start.Y) < threshold.Height) return;
            captionStart = null;
            BeginCaptionDrag();
        }

        private void BeginCaptionDrag()
        {
            if (!IsHandleCreated || (Control.MouseButtons & MouseButtons.Left) == 0) return;
            Point point = Cursor.Position;
            int position = unchecked((point.Y << 16) | (point.X & 0xFFFF));
            ReleaseCapture();
            SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, (IntPtr)position);
        }

        protected override void OnPaint(PaintEventArgs args)
        {
            base.OnPaint(args);
            if (Padding.Left <= 0 || ClientSize.Width < 2 || ClientSize.Height < 2) return;
            using (var pen = new Pen(frameColor))
                args.Graphics.DrawRectangle(pen, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
        }

        internal static int FrameHitTest(Point point, Size size, int edge)
        {
            if (edge <= 0 || point.X < 0 || point.Y < 0 || point.X >= size.Width || point.Y >= size.Height)
                return HTCLIENT;
            bool left = point.X < edge, right = point.X >= size.Width - edge;
            bool top = point.Y < edge, bottom = point.Y >= size.Height - edge;
            if (!left && !right && !top && !bottom) return HTCLIENT;
            int corner = 3 * edge;
            if (point.Y < corner)
            {
                if (point.X < corner) return HTTOPLEFT;
                if (point.X >= size.Width - corner) return HTTOPRIGHT;
            }
            if (point.Y >= size.Height - corner)
            {
                if (point.X < corner) return HTBOTTOMLEFT;
                if (point.X >= size.Width - corner) return HTBOTTOMRIGHT;
            }
            return left ? HTLEFT : right ? HTRIGHT : top ? HTTOP : HTBOTTOM;
        }

        internal static Rectangle MaximizedArea(Rectangle monitor, Rectangle work)
        {
            return new Rectangle(work.Left - monitor.Left, work.Top - monitor.Top, work.Width, work.Height);
        }

        internal static Rectangle MaximizedClient(Rectangle proposed, Rectangle work)
        {
            // Both rectangles use absolute screen coordinates, including on
            // monitors to the left of or above the primary display.
            Rectangle visible = Rectangle.Intersect(proposed, work);
            return visible.Width > 0 && visible.Height > 0 ? visible : proposed;
        }

        private static void FitMaximizedClient(IntPtr hwnd, IntPtr address)
        {
            // A sizable window can extend beyond the work area when zoomed.
            // Use native state during WM_NCCALCSIZE, before WinForms updates
            // WindowState. Both message forms start with the proposed RECT.
            if (address == IntPtr.Zero || !IsZoomed(hwnd)) return;
            var rect = (NativeRect)Marshal.PtrToStructure(address, typeof(NativeRect));
            Rectangle proposed = Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);
            if (proposed.Width <= 0 || proposed.Height <= 0) return;
            var client = MaximizedClient(proposed, Screen.FromRectangle(proposed).WorkingArea);
            if (client == proposed) return;
            rect.Left = client.Left;
            rect.Top = client.Top;
            rect.Right = client.Right;
            rect.Bottom = client.Bottom;
            Marshal.StructureToPtr(rect, address, false);
        }

        protected override void WndProc(ref Message message)
        {
            switch (message.Msg)
            {
                case WM_NCCALCSIZE:
                    FitMaximizedClient(message.HWnd, message.LParam);
                    message.Result = IntPtr.Zero;
                    return;
                case WM_NCPAINT:
                    message.Result = IntPtr.Zero;
                    return;
                case WM_NCACTIVATE:
                    // Let DefWindowProc update activation without drawing a caption.
                    message.LParam = (IntPtr)(-1);
                    break;
                case WM_GETMINMAXINFO:
                    base.WndProc(ref message);
                    if (message.LParam == IntPtr.Zero) return;
                    var info = (MinMaxInfo)Marshal.PtrToStructure(message.LParam, typeof(MinMaxInfo));
                    var screen = Screen.FromHandle(message.HWnd);
                    var bounds = MaximizedArea(screen.Bounds, screen.WorkingArea);
                    info.MaxPosition = bounds.Location;
                    info.MaxSize = new Point(bounds.Width, bounds.Height);
                    info.MinTrackSize = new Point(Math.Min(bounds.Width, info.MinTrackSize.X),
                        Math.Min(bounds.Height, info.MinTrackSize.Y));
                    Marshal.StructureToPtr(info, message.LParam, false);
                    return;
                case WM_NCHITTEST:
                    int xy = unchecked((int)message.LParam.ToInt64());
                    var point = PointToClient(new Point(unchecked((short)xy), xy >> 16));
                    int edge = WindowState == FormWindowState.Normal ? Padding.Left : 0;
                    message.Result = (IntPtr)FrameHitTest(point, ClientSize, edge);
                    return;
            }
            base.WndProc(ref message);
        }
    }
}
