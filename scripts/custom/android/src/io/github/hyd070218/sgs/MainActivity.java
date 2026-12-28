package io.github.hyd070218.sgs;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 安卓应用外壳：全屏、横屏打开网页版。
 *
 * 游戏本身不在安装包里：检查更新、下载、断网也能玩，全由网页版自己负责（scripts/custom/web/）。
 * 所以仓库合并后应用里自动是新版，安装包不用重装；这里只做网页做不到的事，尽量保持简单。
 */
public final class MainActivity extends Activity {
	private static final String HOME = "https://hyd070218.github.io/noname/";
	/** 牌桌样式用到容器查询和 :has()，Chromium 105 起才有 */
	private static final int MIN_ENGINE = 105;
	private static final int PICK_FILE = 1;
	private static final int SAVE_FILE = 2;
	private static final long EXIT_WINDOW_MS = 2500;
	/** 返回键当成 Esc 交给游戏：收弹窗、关面板、开合暂停都由游戏处理。返回 true 表示游戏用上了这一下 */
	private static final String BACK_JS = "(()=>{let missed=false;const end=()=>{missed=true};addEventListener('keydown',end,{once:true});"
		+ "const key=new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true});"
		+ "(document.body||document).dispatchEvent(key);removeEventListener('keydown',end);return key.defaultPrevented||!missed})()";

	private FrameLayout root;
	private WebView web;
	private View offline;
	private boolean failed;
	private long lastBack;
	private ValueCallback<Uri[]> picking;
	private byte[] saving;

	@Override
	protected void onCreate(Bundle state) {
		super.onCreate(state);
		getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
		// 用数据线连电脑、手机上点了允许调试之后，能在 chrome://inspect 里看到牌桌，方便查问题
		WebView.setWebContentsDebuggingEnabled(true);
		root = new FrameLayout(this);
		root.setBackgroundColor(getColor(R.color.night));
		setContentView(root);
		offline = offlineView();
		openGame();
		hideBars(getWindow());
		if (engineReady()) load();
	}

	/* ---------------- 网页 ---------------- */

	private void openGame() {
		web = new WebView(this);
		web.setBackgroundColor(getColor(R.color.night));
		web.setOverScrollMode(View.OVER_SCROLL_NEVER);
		web.setVerticalScrollBarEnabled(false);
		web.setHorizontalScrollBarEnabled(false);
		// 长按是游戏里看牌、看武将的手势，不要系统的复制菜单和震动
		web.setHapticFeedbackEnabled(false);
		WebSettings settings = web.getSettings();
		settings.setJavaScriptEnabled(true);
		settings.setDomStorageEnabled(true);
		settings.setMediaPlaybackRequiresUserGesture(false);
		settings.setUseWideViewPort(true);
		settings.setLoadWithOverviewMode(true);
		settings.setSupportZoom(false);
		// 系统字号调大时网页会跟着放大，牌面文字会挤出去
		settings.setTextZoom(100);
		settings.setAllowFileAccess(false);
		settings.setUserAgentString(settings.getUserAgentString() + " SgsApp/" + version());
		web.addJavascriptInterface(new Bridge(), "SgsApp");
		web.setWebViewClient(new Pages());
		web.setWebChromeClient(new Dialogs());
		root.removeAllViews();
		root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
		root.addView(offline, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
	}

	private void load() {
		failed = false;
		web.loadUrl(HOME);
	}

	private int version() {
		try {
			return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
		} catch (Exception error) {
			return 0;
		}
	}

	private final class Pages extends WebViewClient {
		@Override
		public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
			Uri url = request.getUrl();
			if (url.toString().startsWith(HOME)) return false;
			// 游戏以外的网址交给手机浏览器
			if (request.isForMainFrame() && ("https".equals(url.getScheme()) || "http".equals(url.getScheme()))) {
				try {
					startActivity(new Intent(Intent.ACTION_VIEW, url));
				} catch (ActivityNotFoundException ignored) {
					// 没装浏览器就算了
				}
			}
			return true;
		}

		@Override
		public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
			if (request.isForMainFrame()) showOffline();
		}

		@Override
		public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
			if (request.isForMainFrame()) showOffline();
		}

		@Override
		public void onPageFinished(WebView view, String url) {
			if (!failed) offline.setVisibility(View.GONE);
		}

		/** 内存不够时系统会杀掉网页进程，不处理的话整个应用跟着闪退 */
		@Override
		public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
			if (view != web) return true;
			root.removeAllViews();
			web.destroy();
			openGame();
			load();
			toast(R.string.reloaded);
			return true;
		}
	}

	/* ---------------- 弹窗与选文件 ---------------- */

	private final class Dialogs extends WebChromeClient {
		@Override
		public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
			show(new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton(R.string.ok, (dialog, which) -> result.confirm()).setOnCancelListener(dialog -> result.confirm()));
			return true;
		}

		@Override
		public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
			show(new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton(R.string.ok, (dialog, which) -> result.confirm()).setNegativeButton(R.string.cancel, (dialog, which) -> result.cancel()).setOnCancelListener(dialog -> result.cancel()));
			return true;
		}

		@Override
		public boolean onJsPrompt(WebView view, String url, String message, String value, JsPromptResult result) {
			EditText input = new EditText(MainActivity.this);
			input.setSingleLine();
			input.setText(value);
			show(new AlertDialog.Builder(MainActivity.this).setMessage(message).setView(input).setPositiveButton(R.string.ok, (dialog, which) -> result.confirm(input.getText().toString())).setNegativeButton(R.string.cancel, (dialog, which) -> result.cancel()).setOnCancelListener(dialog -> result.cancel()));
			return true;
		}

		/** 换模式、回大厅都要刷新页面，游戏自己问过了，不再弹“是否离开” */
		@Override
		public boolean onJsBeforeUnload(WebView view, String url, String message, JsResult result) {
			result.confirm();
			return true;
		}

		@Override
		public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
			if (picking != null) picking.onReceiveValue(null);
			picking = callback;
			List<String> types = new ArrayList<>();
			boolean any = false;
			for (String type : params.getAcceptTypes()) {
				if (type.contains("/")) types.add(type);
				else if (!type.isEmpty()) any = true;
			}
			Intent intent = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(!any && types.size() == 1 ? types.get(0) : "*/*");
			if (!any && types.size() > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
			intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
			return open(intent, PICK_FILE);
		}
	}

	private void show(AlertDialog.Builder builder) {
		AlertDialog dialog = builder.create();
		dialog.setCanceledOnTouchOutside(false);
		// 弹窗一拿到焦点，系统就会把导航栏放出来盖住牌桌；先不给焦点，藏好再给
		Window window = dialog.getWindow();
		window.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
		dialog.show();
		hideBars(window);
		window.clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
	}

	/** 网页能直接叫的本领，对应网页里的 window.SgsApp；网页那头在 scripts/custom/web/boot.js */
	private final class Bridge {
		/** 导出的存档、录像：系统的“另存为”让玩家自己选放哪里 */
		@JavascriptInterface
		public void save(String name, String type, String base64) {
			byte[] data = Base64.decode(base64, Base64.DEFAULT);
			runOnUiThread(() -> {
				saving = data;
				open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type.isEmpty() ? "application/octet-stream" : type).putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE);
			});
		}
	}

	private boolean open(Intent intent, int request) {
		try {
			startActivityForResult(intent, request);
			return true;
		} catch (ActivityNotFoundException error) {
			onActivityResult(request, RESULT_CANCELED, null);
			return true;
		}
	}

	@Override
	protected void onActivityResult(int request, int code, Intent data) {
		Uri uri = code == RESULT_OK && data != null ? data.getData() : null;
		if (request == PICK_FILE && picking != null) {
			Uri[] files = uri == null ? null : new Uri[] { uri };
			if (code == RESULT_OK && data != null && data.getClipData() != null) {
				files = new Uri[data.getClipData().getItemCount()];
				for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
			}
			picking.onReceiveValue(files);
			picking = null;
		} else if (request == SAVE_FILE) {
			byte[] content = saving;
			saving = null;
			if (uri == null || content == null) return;
			try (OutputStream out = getContentResolver().openOutputStream(uri)) {
				out.write(content);
				toast(R.string.saved);
			} catch (Exception error) {
				toast(R.string.save_failed);
			}
		}
	}

	/* ---------------- 连不上网 ---------------- */

	private void showOffline() {
		failed = true;
		offline.setVisibility(View.VISIBLE);
	}

	private View offlineView() {
		LinearLayout box = new LinearLayout(this);
		box.setOrientation(LinearLayout.VERTICAL);
		box.setGravity(Gravity.CENTER);
		box.setBackgroundColor(getColor(R.color.night));
		box.setClickable(true);
		TextView text = new TextView(this);
		text.setText(R.string.offline);
		text.setTextColor(Color.rgb(243, 226, 184));
		text.setTextSize(17);
		text.setGravity(Gravity.CENTER);
		text.setLineSpacing(0, 1.4f);
		Button retry = new Button(this);
		retry.setText(R.string.retry);
		retry.setOnClickListener(view -> load());
		LinearLayout.LayoutParams wrap = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		wrap.topMargin = (int) (20 * getResources().getDisplayMetrics().density);
		box.addView(text);
		box.addView(retry, wrap);
		box.setVisibility(View.GONE);
		return box;
	}

	/* ---------------- 系统 ---------------- */

	/** 太旧的网页组件打开游戏只会满屏报错，先说清楚怎么更新，玩家坚持再载入 */
	private boolean engineReady() {
		Matcher chrome = Pattern.compile("Chrome/(\\d+)").matcher(web.getSettings().getUserAgentString());
		int engine = chrome.find() ? Integer.parseInt(chrome.group(1)) : MIN_ENGINE;
		if (engine >= MIN_ENGINE) return true;
		show(new AlertDialog.Builder(this).setCancelable(false).setTitle(R.string.old_engine_title).setMessage(getString(R.string.old_engine, engine, MIN_ENGINE)).setPositiveButton(R.string.old_engine_update, (dialog, which) -> {
			try {
				startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview")));
			} catch (ActivityNotFoundException error) {
				toast(R.string.no_store);
			}
			finish();
		}).setNegativeButton(R.string.old_engine_go, (dialog, which) -> load()));
		return false;
	}

	@SuppressWarnings("deprecation")
	private void hideBars(Window window) {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
			WindowInsetsController bars = window.getDecorView().getWindowInsetsController();
			if (bars == null) return;
			bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
			bars.hide(WindowInsets.Type.systemBars());
		} else {
			window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
		}
	}

	private void toast(int text) {
		Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
	}

	@Override
	public void onWindowFocusChanged(boolean focused) {
		super.onWindowFocusChanged(focused);
		if (focused) hideBars(getWindow());
	}

	@Override
	@SuppressWarnings("deprecation")
	public void onBackPressed() {
		if (offline.getVisibility() == View.VISIBLE) {
			finish();
			return;
		}
		web.evaluateJavascript(BACK_JS, used -> {
			if ("true".equals(used)) return;
			long now = SystemClock.elapsedRealtime();
			if (now - lastBack < EXIT_WINDOW_MS) finish();
			else toast(R.string.back_again);
			lastBack = now;
		});
	}

	/** 切到别的应用时牌局停住，不耗电也不出声；切回来接着打 */
	@Override
	protected void onStop() {
		super.onStop();
		web.onPause();
		web.pauseTimers();
	}

	@Override
	protected void onStart() {
		super.onStart();
		web.resumeTimers();
		web.onResume();
		if (failed) load();
	}

	@Override
	protected void onDestroy() {
		root.removeAllViews();
		web.resumeTimers();
		web.destroy();
		super.onDestroy();
	}
}
