package com.dsh.mdviewer;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.text.Editable;
import android.text.InputType;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MenuItem;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.ScrollView;
import android.widget.SimpleAdapter;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Markdown 预览与编写：本地渲染 .md / 剪贴板 / 分享文字，内置编辑器和格式按钮，
 * 可保存 .md、导出自包含 HTML。界面只依赖平台 WebView 与一个 JS 桥，没有第三方库。
 */
public class MainActivity extends Activity {
    private static final int REQ_OPEN = 1;
    private static final int REQ_SAVE_HTML = 2;
    private static final int REQ_SAVE_MD = 3;
    private static final int REQ_INDEX = 4;
    private static final int MAX_BYTES = 512 * 1024;
    private static final String PREFS = "mdviewer";
    private static final String INDEX_PREFS = "mdviewer-index";
    private static final String SAMPLE =
        "# Markdown 预览\n\n"
        + "这是独立的 Markdown 预览与编写 App：不依赖 DSH，也能打开文件或看分享过来的文字。\n\n"
        + "## 怎么用\n\n"
        + "1. 右上角「⋯」→「打开文件」，或用文件管理器的「打开方式」选本 App。\n"
        + "2. 「⋯」→「粘贴」把剪贴板里的 Markdown 渲染出来。\n"
        + "3. 上方切换「预览 / 编辑」；编辑时底部有格式按钮。\n"
        + "4. 点「保存」存成 `.md`（长按可另存为），「⋯」→「导出 HTML」存成自包含网页。\n"
        + "5. 点「会话」查看 DSH Go 各会话生成的 `.md`（第一次需要选索引文件）。\n\n"
        + "## 支持的语法\n\n"
        + "标题、**粗体**、*斜体*、~~删除线~~、`行内代码`、[链接](https://example.com)、图片、表格、任务清单、代码块：\n\n"
        + "```js\nconst answer = 42\nconsole.log(answer)\n```\n\n"
        + "| 名称 | 值 |\n| :--- | ---: |\n| Markdown | 支持 |\n| 离线 | 支持 |\n\n"
        + "- [x] 本地渲染\n- [ ] 远程图片需要联网\n\n"
        + "> 远程图片和链接需要联网，其余内容全部在本机渲染。\n";

    private WebView web;
    private EditText editor;
    private LinearLayout rootView;
    private LinearLayout modeRow;
    private LinearLayout modeSegment;
    private LinearLayout formatBar;
    private ScrollView formatScroll;
    private View formatDivider;
    private TextView headerTitle;
    private TextView headerSub;
    private TextView sessionsButton;
    private TextView moreButton;
    private Button saveButton;
    private Button modePreview;
    private Button modeEdit;
    private volatile String markdown = SAMPLE;
    private volatile String docTitle = "示例";
    private String pendingHtml = null;
    private String pendingMd = null;
    private Uri currentUri = null;
    private boolean currentWritable = false;
    private String lastSavedText = SAMPLE;
    private boolean pageReady = false;
    private boolean dark = false;
    private boolean editing = false;
    private boolean deleteDraft = false;

    @Override
    protected void onCreate(Bundle saved) {
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
        setTheme(night ? android.R.style.Theme_Material_NoActionBar
            : android.R.style.Theme_Material_Light_NoActionBar);
        super.onCreate(saved);
        dark = night;
        buildUi();
        web.loadUrl("file:///android_asset/viewer.html");
        if (saved != null) {
            restoreState(saved);
        } else if (!handleIntent(getIntent())) {
            restoreDraft();
            applyMode();
        }
    }

    private void buildUi() {
        rootView = new LinearLayout(this);
        rootView.setOrientation(LinearLayout.VERTICAL);

        LinearLayout appBar = new LinearLayout(this);
        appBar.setOrientation(LinearLayout.HORIZONTAL);
        appBar.setGravity(Gravity.CENTER_VERTICAL);
        appBar.setPadding(dp(16), 0, dp(6), 0);

        LinearLayout titleBox = new LinearLayout(this);
        titleBox.setOrientation(LinearLayout.VERTICAL);
        headerTitle = new TextView(this);
        headerTitle.setTextSize(15);
        headerTitle.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        headerTitle.setSingleLine(true);
        headerTitle.setEllipsize(TextUtils.TruncateAt.END);
        headerSub = new TextView(this);
        headerSub.setTextSize(11);
        headerSub.setSingleLine(true);
        headerSub.setEllipsize(TextUtils.TruncateAt.END);
        titleBox.addView(headerTitle);
        titleBox.addView(headerSub);

        sessionsButton = makeTextAction("会话", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openSessionList();
            }
        });
        saveButton = new Button(this);
        saveButton.setText("保存");
        saveButton.setAllCaps(false);
        saveButton.setTextSize(13);
        saveButton.setMinHeight(0);
        saveButton.setMinimumHeight(0);
        saveButton.setMinWidth(0);
        saveButton.setMinimumWidth(0);
        saveButton.setPadding(dp(14), 0, dp(14), 0);
        saveButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                saveDocument();
            }
        });
        saveButton.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                saveAs(currentText());
                return true;
            }
        });
        moreButton = makeTextAction("⋯", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                showMenu();
            }
        });
        moreButton.setTextSize(22);
        moreButton.setPadding(dp(8), 0, dp(8), 0);

        appBar.addView(titleBox, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        appBar.addView(sessionsButton, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, dp(36)));
        LinearLayout.LayoutParams saveParams = new LinearLayout.LayoutParams(dp(68), dp(34));
        saveParams.setMargins(dp(4), 0, dp(2), 0);
        appBar.addView(saveButton, saveParams);
        appBar.addView(moreButton, new LinearLayout.LayoutParams(dp(40), dp(40)));

        modeRow = new LinearLayout(this);
        modeRow.setGravity(Gravity.CENTER);
        modeRow.setPadding(0, 0, 0, dp(6));
        modeSegment = new LinearLayout(this);
        modeSegment.setOrientation(LinearLayout.HORIZONTAL);
        modeSegment.setGravity(Gravity.CENTER_VERTICAL);
        modeSegment.setPadding(dp(3), dp(3), dp(3), dp(3));
        modePreview = makeSegmentButton("预览", false);
        modeEdit = makeSegmentButton("编辑", true);
        modeSegment.addView(modePreview, new LinearLayout.LayoutParams(dp(86), dp(30)));
        modeSegment.addView(modeEdit, new LinearLayout.LayoutParams(dp(86), dp(30)));
        modeRow.addView(modeSegment, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        editor = new EditText(this);
        editor.setGravity(Gravity.TOP | Gravity.START);
        editor.setInputType(InputType.TYPE_CLASS_TEXT
            | InputType.TYPE_TEXT_FLAG_MULTI_LINE
            | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        editor.setTypeface(Typeface.SANS_SERIF);
        editor.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        editor.setLineSpacing(0, 1.5f);
        editor.setPadding(dp(18), dp(16), dp(18), dp(16));
        editor.setHint("开始写 Markdown…");
        editor.setText(SAMPLE);
        editor.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
                markdown = s.toString();
            }

            @Override
            public void afterTextChanged(Editable s) {
                updateHeader();
            }
        });

        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setTextZoom(Math.round(getResources().getConfiguration().fontScale * 100f));
        web.addJavascriptInterface(new Host(), "MdHost");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                applyTheme();
                show();
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith("file:///android_asset/viewer.html")) return false;
                String scheme = request.getUrl().getScheme();
                scheme = scheme == null ? "" : scheme.toLowerCase();
                if (scheme.equals("http") || scheme.equals("https") || scheme.equals("mailto")) {
                    openExternal(request.getUrl());
                } else {
                    toast("暂不支持打开这种链接");
                }
                return true;
            }
        });

        formatBar = new LinearLayout(this);
        formatBar.setOrientation(LinearLayout.HORIZONTAL);
        formatBar.setGravity(Gravity.CENTER_VERTICAL);
        formatBar.setPadding(dp(8), 0, dp(8), 0);
        formatScroll = new ScrollView(this);
        formatScroll.setHorizontalScrollBarEnabled(false);
        formatScroll.setVerticalScrollBarEnabled(false);
        formatScroll.addView(formatBar,
            new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        String[] labels = {"标题", "粗体", "斜体", "代码", "列表", "引用", "链接", "表格", "代码块"};
        String[] keys = {"h", "b", "i", "code", "list", "quote", "link", "table", "block"};
        for (int i = 0; i < labels.length; i++) {
            Button button = makeFormatButton(labels[i], keys[i]);
            LinearLayout.LayoutParams params =
                new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(38));
            params.setMargins(dp(1), 0, dp(1), 0);
            formatBar.addView(button, params);
        }
        formatDivider = new View(this);

        rootView.addView(appBar, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(56)));
        rootView.addView(modeRow, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(42)));
        rootView.addView(editor, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        rootView.addView(web, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        rootView.addView(formatDivider, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(1)));
        rootView.addView(formatScroll, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(46)));
        setContentView(rootView);
        applyTheme();
        applyMode();
    }

    private TextView makeTextAction(String label, View.OnClickListener click) {
        TextView view = new TextView(this);
        view.setText(label);
        view.setGravity(Gravity.CENTER);
        view.setTextSize(13);
        view.setPadding(dp(10), dp(6), dp(10), dp(6));
        view.setClickable(true);
        view.setFocusable(true);
        view.setOnClickListener(click);
        TypedValue value = new TypedValue();
        getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, value, true);
        if (value.resourceId != 0) view.setBackgroundResource(value.resourceId);
        return view;
    }

    private Button makeFormatButton(String label, final String key) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(13);
        button.setMinHeight(0);
        button.setMinimumHeight(0);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(dp(10), 0, dp(10), 0);
        button.setFocusable(false);
        button.setFocusableInTouchMode(false);
        button.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                applyFormat(key);
            }
        });
        TypedValue value = new TypedValue();
        getTheme().resolveAttribute(android.R.attr.selectableItemBackground, value, true);
        if (value.resourceId != 0) button.setBackgroundResource(value.resourceId);
        return button;
    }

    private Button makeSegmentButton(String label, final boolean targetEditing) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(13);
        button.setMinHeight(0);
        button.setMinimumHeight(0);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(0, 0, 0, 0);
        button.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                setEditing(targetEditing);
            }
        });
        return button;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private boolean isNight() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
    }

    private GradientDrawable rounded(int color, int radiusDp) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setShape(GradientDrawable.RECTANGLE);
        drawable.setColor(color);
        drawable.setCornerRadius(dp(radiusDp));
        return drawable;
    }

    private void updateModeButtons() {
        if (modeSegment == null || modePreview == null || modeEdit == null) return;
        int track = dark ? 0xFF2D323C : 0xFFE7EBF3;
        int accent = dark ? 0xFF97B1F0 : 0xFF4B67B4;
        int onAccent = dark ? 0xFF121C34 : 0xFFFFFFFF;
        int muted = dark ? 0xFFB6BBC5 : 0xFF4F5562;
        modeSegment.setBackground(rounded(track, 18));
        modePreview.setBackground(editing
            ? new ColorDrawable(Color.TRANSPARENT) : rounded(accent, 15));
        modeEdit.setBackground(editing
            ? rounded(accent, 15) : new ColorDrawable(Color.TRANSPARENT));
        modePreview.setTextColor(editing ? muted : onAccent);
        modeEdit.setTextColor(editing ? onAccent : muted);
        modePreview.setTypeface(Typeface.DEFAULT, editing ? Typeface.NORMAL : Typeface.BOLD);
        modeEdit.setTypeface(Typeface.DEFAULT, editing ? Typeface.BOLD : Typeface.NORMAL);
    }

    private void updateHeader() {
        if (headerTitle == null) return;
        headerTitle.setText(docTitle == null || docTitle.isEmpty() ? "Markdown" : docTitle);
        boolean dirty = isDirty();
        String state = dirty ? "未保存" : (currentUri != null ? "已保存" : "Markdown 文档");
        headerSub.setText(state);
        int accent = dark ? 0xFF97B1F0 : 0xFF4B67B4;
        int muted = dark ? 0xFF9A9EA9 : 0xFF646974;
        headerSub.setTextColor(dirty ? accent : muted);
    }

    private void applyTheme() {
        dark = isNight();
        int pageBg = dark ? 0xFF1C1F28 : 0xFFF0F4FD;
        int fg = dark ? 0xFFE6E9F0 : 0xFF1E232E;
        int muted = dark ? 0xFF9A9EA9 : 0xFF646974;
        int rule = dark ? 0xFF343841 : 0xFFDCE0E8;
        View decor = getWindow().getDecorView();
        decor.setBackgroundColor(pageBg);
        getWindow().setStatusBarColor(pageBg);
        int flags = decor.getSystemUiVisibility();
        if (dark) {
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        } else {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            getWindow().setNavigationBarColor(pageBg);
            if (dark) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            } else {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        decor.setSystemUiVisibility(flags);
        if (rootView != null) rootView.setBackgroundColor(pageBg);
        if (modeRow != null) modeRow.setBackgroundColor(pageBg);
        if (formatScroll != null) formatScroll.setBackgroundColor(pageBg);
        if (formatBar != null) formatBar.setBackgroundColor(pageBg);
        if (formatDivider != null) formatDivider.setBackgroundColor(rule);
        if (headerTitle != null) headerTitle.setTextColor(fg);
        if (sessionsButton != null) sessionsButton.setTextColor(dark ? 0xFFB6BBC5 : 0xFF4F5562);
        if (moreButton != null) moreButton.setTextColor(muted);
        if (saveButton != null) {
            int accent = dark ? 0xFF97B1F0 : 0xFF4B67B4;
            int onAccent = dark ? 0xFF121C34 : 0xFFFFFFFF;
            saveButton.setTextColor(onAccent);
            saveButton.setBackground(rounded(accent, 17));
        }
        if (formatBar != null) {
            for (int i = 0; i < formatBar.getChildCount(); i++) {
                View child = formatBar.getChildAt(i);
                if (child instanceof TextView) {
                    ((TextView) child).setTextColor(dark ? 0xFFB6BBC5 : 0xFF4F5562);
                }
            }
        }
        if (editor != null) {
            editor.setTextColor(fg);
            editor.setHintTextColor(muted);
            editor.setBackgroundColor(pageBg);
        }
        if (web != null) {
            web.setBackgroundColor(pageBg);
            if (pageReady) {
                web.evaluateJavascript("window.mdSetDark(" + (dark ? "true" : "false") + ")", null);
            }
        }
        updateModeButtons();
        updateHeader();
    }

    private String currentText() {
        return editor == null ? markdown : editor.getText().toString();
    }

    private boolean isDirty() {
        return !currentText().equals(lastSavedText);
    }

    private void applyMode() {
        int editingVisibility = editing ? View.VISIBLE : View.GONE;
        int previewVisibility = editing ? View.GONE : View.VISIBLE;
        if (editor != null) editor.setVisibility(editingVisibility);
        if (formatScroll != null) formatScroll.setVisibility(editingVisibility);
        if (formatDivider != null) formatDivider.setVisibility(editingVisibility);
        if (web != null) web.setVisibility(previewVisibility);
        updateModeButtons();
        updateHeader();
        if (editing && editor != null) {
            editor.requestFocus();
        } else if (!editing) {
            if (editor != null) {
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.hideSoftInputFromWindow(editor.getWindowToken(), 0);
            }
            show();
        }
    }

    private void setEditing(boolean value) {
        if (editing == value) return;
        editing = value;
        markdown = currentText();
        applyMode();
    }

    private void showMenu() {
        PopupMenu popup = new PopupMenu(this, moreButton);
        popup.getMenu().add(0, 1, 0, "打开文件");
        popup.getMenu().add(0, 2, 1, "粘贴");
        popup.getMenu().add(0, 3, 2, "新建");
        popup.getMenu().add(0, 4, 3, "另存为");
        popup.getMenu().add(0, 5, 4, "导出 HTML");
        popup.getMenu().add(0, 6, 5, "会话 Markdown");
        popup.setOnMenuItemClickListener(new PopupMenu.OnMenuItemClickListener() {
            @Override
            public boolean onMenuItemClick(MenuItem item) {
                switch (item.getItemId()) {
                    case 1:
                        confirmDiscard(new Runnable() {
                            @Override
                            public void run() {
                                pickFile();
                            }
                        });
                        return true;
                    case 2:
                        pasteIntoDocument();
                        return true;
                    case 3:
                        confirmDiscard(new Runnable() {
                            @Override
                            public void run() {
                                newDocument();
                            }
                        });
                        return true;
                    case 4:
                        saveAs(currentText());
                        return true;
                    case 5:
                        exportHtml();
                        return true;
                    case 6:
                        openSessionList();
                        return true;
                    default:
                        return false;
                }
            }
        });
        popup.show();
    }

    private void show() {
        if (pageReady && web != null) {
            markdown = currentText();
            web.evaluateJavascript("window.mdShow()", null);
        }
    }

    private void confirmDiscard(final Runnable action) {
        if (!isDirty()) {
            action.run();
            return;
        }
        new AlertDialog.Builder(this)
            .setMessage("当前有未保存的修改，继续会丢掉这些修改。")
            .setPositiveButton("继续", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    action.run();
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private static String normalize(String text) {
        String value = text == null ? "" : text.replace("\r\n", "\n").replace('\r', '\n');
        if (value.startsWith("\uFEFF")) value = value.substring(1);
        return value;
    }

    private static String trimToBytes(String text, int maxBytes) {
        int low = 0;
        int high = text.length();
        while (low < high) {
            int mid = (low + high + 1) >>> 1;
            if (text.substring(0, mid).getBytes(StandardCharsets.UTF_8).length <= maxBytes) {
                low = mid;
            } else {
                high = mid - 1;
            }
        }
        if (low > 0 && Character.isHighSurrogate(text.charAt(low - 1))) low -= 1;
        return text.substring(0, low);
    }

    private void setEditorText(String value) {
        editor.setText(value);
        markdown = value;
    }

    private void loadDocument(String text, String title, Uri uri, boolean writable, String baseline) {
        String value = normalize(text);
        if (value.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            value = trimToBytes(value, MAX_BYTES);
            toast("内容超过 512 KiB，只显示开头");
        }
        setEditorText(value);
        editor.setSelection(0);
        markdown = value;
        docTitle = title == null || title.trim().isEmpty() ? "Markdown" : title.trim();
        lastSavedText = baseline == null ? value : baseline;
        currentUri = uri;
        currentWritable = writable;
        pendingHtml = null;
        pendingMd = null;
        updateHeader();
        show();
    }

    private void newDocument() {
        loadDocument("", "未命名.md", null, false, "");
        editing = true;
        applyMode();
    }

    private void applyFormat(String key) {
        if ("new".equals(key)) {
            confirmDiscard(new Runnable() {
                @Override
                public void run() {
                    newDocument();
                }
            });
            return;
        }
        if (editor.getSelectionStart() < 0) {
            editor.setSelection(editor.getText().length());
        }
        if ("h".equals(key)) {
            prefixLines("## ");
        } else if ("b".equals(key)) {
            wrapSelection("**", "**", "加粗");
        } else if ("i".equals(key)) {
            wrapSelection("*", "*", "斜体");
        } else if ("code".equals(key)) {
            wrapSelection("`", "`", "代码");
        } else if ("list".equals(key)) {
            prefixLines("- ");
        } else if ("quote".equals(key)) {
            prefixLines("> ");
        } else if ("link".equals(key)) {
            wrapSelection("[", "](https://)", "文字");
        } else if ("table".equals(key)) {
            insertAtCursor("\n| 列 1 | 列 2 |\n| --- | --- |\n|  |  |\n");
        } else if ("block".equals(key)) {
            wrapCodeBlock();
        }
    }

    private void wrapCodeBlock() {
        Editable text = editor.getText();
        int start = editor.getSelectionStart();
        int end = editor.getSelectionEnd();
        if (start < 0) {
            start = text.length();
            end = start;
        }
        if (start > end) {
            int tmp = start;
            start = end;
            end = tmp;
        }
        String selected = text.subSequence(start, end).toString();
        String inner = selected.isEmpty() ? "代码" : selected;
        String lead = start > 0 && text.charAt(start - 1) != '\n' ? "\n" : "";
        String block = lead + "```\n" + inner + "\n```\n";
        text.replace(start, end, block);
        int innerStart = start + lead.length() + 4;
        editor.setSelection(innerStart, innerStart + inner.length());
        editor.requestFocus();
    }

    private void wrapSelection(String before, String after, String placeholder) {
        Editable text = editor.getText();
        int start = editor.getSelectionStart();
        int end = editor.getSelectionEnd();
        if (start < 0) {
            start = text.length();
            end = start;
        }
        if (start > end) {
            int tmp = start;
            start = end;
            end = tmp;
        }
        String selected = text.subSequence(start, end).toString();
        String inner = selected.isEmpty() ? placeholder : selected;
        text.replace(start, end, before + inner + after);
        int innerStart = start + before.length();
        editor.setSelection(innerStart, innerStart + inner.length());
        editor.requestFocus();
    }

    private void prefixLines(String prefix) {
        Editable text = editor.getText();
        int start = editor.getSelectionStart();
        int end = editor.getSelectionEnd();
        if (start < 0) {
            start = text.length();
            end = start;
        }
        if (start > end) {
            int tmp = start;
            start = end;
            end = tmp;
        }
        int lineStart = start;
        while (lineStart > 0 && text.charAt(lineStart - 1) != '\n') lineStart -= 1;
        int lineEnd = end;
        while (lineEnd < text.length() && text.charAt(lineEnd) != '\n') lineEnd += 1;
        String block = text.subSequence(lineStart, lineEnd).toString();
        String[] lines = block.split("\n", -1);
        StringBuilder builder = new StringBuilder();
        for (int i = 0; i < lines.length; i++) {
            if (i > 0) builder.append('\n');
            builder.append(prefix).append(lines[i]);
        }
        text.replace(lineStart, lineEnd, builder.toString());
        editor.setSelection(lineStart, lineStart + builder.length());
        editor.requestFocus();
    }

    private void insertAtCursor(String snippet) {
        Editable text = editor.getText();
        int start = editor.getSelectionStart();
        int end = editor.getSelectionEnd();
        if (start < 0) {
            start = text.length();
            end = start;
        }
        if (end < start) end = start;
        text.replace(start, end, snippet);
        editor.setSelection(start + snippet.length());
        editor.requestFocus();
    }

    private boolean handleIntent(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            CharSequence shared = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (shared != null && !shared.toString().trim().isEmpty()) {
                final String text = shared.toString();
                loadDocument(text, "分享的 Markdown", null, false, "");
            } else {
                toast("分享内容里没有文字");
            }
            return true;
        }
        if (Intent.ACTION_VIEW.equals(action)) {
            Uri uri = intent.getData();
            if (uri != null) {
                readUri(uri, false, false);
                return true;
            }
        }
        return false;
    }

    private void pickFile() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("text/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES,
            new String[]{"text/plain", "text/markdown", "text/x-markdown"});
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            startActivityForResult(intent, REQ_OPEN);
        } catch (Exception e) {
            toast("没有可用的文件选择器");
        }
    }

    private void pasteIntoDocument() {
        ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData clip = clipboard == null ? null : clipboard.getPrimaryClip();
        if (clip == null || clip.getItemCount() == 0) {
            toast("剪贴板里没有文字");
            return;
        }
        CharSequence text = clip.getItemAt(0).coerceToText(this);
        if (text == null || text.toString().trim().isEmpty()) {
            toast("剪贴板里没有文字");
            return;
        }
        final String clipText = text.toString();
        confirmDiscard(new Runnable() {
            @Override
            public void run() {
                loadDocument(clipText, "粘贴的 Markdown", null, false, "");
            }
        });
    }

    private void saveDocument() {
        final String text = currentText();
        if (currentUri != null && currentWritable) {
            try {
                writeUri(currentUri, text);
                lastSavedText = text;
                markdown = text;
                updateHeader();
                toast("已保存");
                return;
            } catch (Exception e) {
                currentWritable = false;
            }
        }
        saveAs(text);
    }

    private void saveAs(final String text) {
        pendingMd = text;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("text/plain");
        intent.putExtra(Intent.EXTRA_TITLE, safeName(docTitle) + ".md");
        try {
            startActivityForResult(intent, REQ_SAVE_MD);
        } catch (Exception e) {
            pendingMd = null;
            toast("没有可用的保存位置");
        }
    }

    private void writeUri(Uri uri, String text) throws Exception {
        OutputStream output;
        try {
            output = getContentResolver().openOutputStream(uri, "wt");
        } catch (Exception e) {
            output = getContentResolver().openOutputStream(uri, "w");
        }
        if (output == null) throw new IllegalStateException("no stream");
        try {
            output.write(text.getBytes(StandardCharsets.UTF_8));
            output.flush();
        } finally {
            output.close();
        }
    }

    private void exportHtml() {
        if (web == null) return;
        markdown = currentText();
        web.evaluateJavascript(
            "(function(){try{return window.mdDocument ? window.mdDocument() : '';}catch(e){return '';}})()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if (value == null || value.equals("null")) {
                        toast("导出失败：页面还没准备好");
                        return;
                    }
                    String html;
                    try {
                        html = new JSONArray("[" + value + "]").getString(0);
                    } catch (Exception e) {
                        toast("导出失败，请稍后再试");
                        return;
                    }
                    if (html == null || html.isEmpty()) {
                        toast("导出失败，请稍后再试");
                        return;
                    }
                    pendingHtml = html;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("text/html");
                    intent.putExtra(Intent.EXTRA_TITLE, safeName(docTitle) + ".html");
                    try {
                        startActivityForResult(intent, REQ_SAVE_HTML);
                    } catch (Exception e) {
                        pendingHtml = null;
                        toast("没有可用的保存位置");
                    }
                }
            });
    }

    private Uri storedIndexUri() {
        String value = getSharedPreferences(INDEX_PREFS, MODE_PRIVATE).getString("uri", "");
        if (value == null || value.isEmpty()) return null;
        return Uri.parse(value);
    }

    private void openSessionList() {
        Uri uri = storedIndexUri();
        if (uri == null) {
            promptSelectIndex();
            return;
        }
        readIndex(uri);
    }

    private void promptSelectIndex() {
        new AlertDialog.Builder(this)
            .setTitle("会话输出的 Markdown")
            .setMessage("还没有选择索引。先在 DSH Go 的「加号 → 同步会话」里同步，再选择 "
                + "Download/DSH-Go/dsh-md-index.json。只需要选一次。")
            .setPositiveButton("选择文件", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    chooseIndexFile();
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void chooseIndexFile() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        try {
            startActivityForResult(intent, REQ_INDEX);
        } catch (Exception e) {
            toast("没有可用的文件选择器");
        }
    }

    private String formatItemTime(long millis) {
        if (millis <= 0) return "";
        return new SimpleDateFormat("MM-dd HH:mm", Locale.getDefault()).format(new Date(millis));
    }

    private void readIndex(final Uri uri) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                    if (!scheme.equals("content") && !scheme.equals("file")) {
                        throw new SecurityException("bad scheme");
                    }
                    byte[] bytes = readAll(uri, scheme, 16 * 1024 * 1024);
                    if (bytes == null) throw new IllegalStateException("too large");
                    JSONObject root = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
                    JSONArray array = root.optJSONArray("items");
                    final List<Map<String, String>> rows = new ArrayList<Map<String, String>>();
                    final List<String> contents = new ArrayList<String>();
                    final List<String> names = new ArrayList<String>();
                    if (array != null) {
                        for (int i = 0; i < array.length(); i++) {
                            JSONObject item = array.optJSONObject(i);
                            if (item == null) continue;
                            String content = item.optString("content", "");
                            if (content.isEmpty()) continue;
                            String title = item.optString("title", item.optString("name", "Markdown"));
                            String sessionTitle = item.optString("sessionTitle", "");
                            long updatedAt = item.optLong("updatedAt", 0);
                            Map<String, String> row = new HashMap<String, String>();
                            row.put("title", title);
                            row.put("sub", (sessionTitle.isEmpty() ? "会话" : sessionTitle)
                                + " · " + formatItemTime(updatedAt));
                            rows.add(row);
                            contents.add(content);
                            names.add(item.optString("name", title + ".md"));
                        }
                    }
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            showSessionList(rows, contents, names);
                        }
                    });
                } catch (SecurityException e) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            getSharedPreferences(INDEX_PREFS, MODE_PRIVATE).edit().remove("uri").apply();
                            toast("没有权限读取索引，请重新选择");
                            promptSelectIndex();
                        }
                    });
                } catch (Exception e) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            toast("读取会话索引失败，请稍后再试");
                        }
                    });
                }
            }
        }, "md-index").start();
    }

    private void showSessionList(final List<Map<String, String>> rows,
                                 final List<String> contents, final List<String> names) {
        if (rows.isEmpty()) {
            new AlertDialog.Builder(this)
                .setTitle("会话输出的 Markdown")
                .setMessage("还没有同步到会话生成的 .md。先在 DSH Go 里点「加号 → 同步会话」，再回来刷新。")
                .setPositiveButton("刷新", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialog, int which) {
                        Uri uri = storedIndexUri();
                        if (uri != null) readIndex(uri);
                    }
                })
                .setNeutralButton("换索引", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialog, int which) {
                        chooseIndexFile();
                    }
                })
                .setNegativeButton("关闭", null)
                .show();
            return;
        }
        SimpleAdapter adapter = new SimpleAdapter(this, rows, android.R.layout.simple_list_item_2,
            new String[]{"title", "sub"}, new int[]{android.R.id.text1, android.R.id.text2});
        new AlertDialog.Builder(this)
            .setTitle("会话输出的 Markdown")
            .setAdapter(adapter, new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    if (which < 0 || which >= contents.size()) return;
                    final String content = contents.get(which);
                    final String name = names.get(which);
                    confirmDiscard(new Runnable() {
                        @Override
                        public void run() {
                            loadDocument(content, name, null, false, content);
                            editing = false;
                            applyMode();
                        }
                    });
                }
            })
            .setPositiveButton("刷新", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    Uri uri = storedIndexUri();
                    if (uri != null) readIndex(uri);
                }
            })
            .setNeutralButton("换索引", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    chooseIndexFile();
                }
            })
            .setNegativeButton("关闭", null)
            .show();
    }

    private static String safeName(String title) {
        String base = title == null ? "markdown" : title;
        int slash = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
        if (slash >= 0) base = base.substring(slash + 1);
        base = base.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "").trim();
        base = base.replaceAll("\\.(md|markdown|mdown|txt)$", "");
        if (base.isEmpty()) base = "markdown";
        if (base.length() > 60) base = base.substring(0, 60);
        return base;
    }

    private void readUri(final Uri uri, final boolean rememberUri, final boolean writable) {
        final String scheme = uri.getScheme() == null ? "" : uri.getScheme();
        if (!scheme.equals("content") && !scheme.equals("file")) {
            toast("无法读取这个文件");
            return;
        }
        final String name = displayName(uri);
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    byte[] bytes = readAll(uri, scheme, MAX_BYTES);
                    if (bytes == null) {
                        postToast("文件超过 512 KiB，请先截短");
                        return;
                    }
                    int scan = Math.min(bytes.length, 8192);
                    for (int i = 0; i < scan; i++) {
                        if (bytes[i] == 0) {
                            postToast("这看起来不是文本文件");
                            return;
                        }
                    }
                    String text = new String(bytes, StandardCharsets.UTF_8);
                    int bad = 0;
                    for (int i = 0; i < text.length(); i++) {
                        if (text.charAt(i) == '\uFFFD') bad += 1;
                    }
                    if (bad > 3 && bad > text.length() / 100) {
                        postToast("这看起来不是 UTF-8 文本文件");
                        return;
                    }
                    final String content = text;
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            loadDocument(content, name,
                                rememberUri ? uri : null, rememberUri && writable, content);
                        }
                    });
                } catch (Exception e) {
                    postToast("读取文件失败");
                }
            }
        }, "md-read").start();
    }

    private byte[] readAll(Uri uri, String scheme, int maxBytes) throws Exception {
        InputStream input;
        if (scheme.equals("content")) {
            input = getContentResolver().openInputStream(uri);
        } else {
            input = new FileInputStream(new File(uri.getPath()));
        }
        if (input == null) throw new IllegalStateException("no stream");
        try {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
                if (output.size() > maxBytes) return null;
            }
            return output.toByteArray();
        } finally {
            input.close();
        }
    }

    private String displayName(Uri uri) {
        String name = null;
        if ("content".equals(uri.getScheme())) {
            Cursor cursor = null;
            try {
                cursor = getContentResolver().query(uri,
                    new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
                if (cursor != null && cursor.moveToFirst()) {
                    int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (index >= 0) name = cursor.getString(index);
                }
            } catch (Exception ignored) {
            } finally {
                if (cursor != null) cursor.close();
            }
        }
        if (name == null || name.trim().isEmpty()) {
            String last = uri.getLastPathSegment();
            name = last == null || last.trim().isEmpty() ? "Markdown" : last;
        }
        return name;
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception e) {
            toast("没有可以打开链接的应用");
        }
    }

    private void postToast(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                toast(message);
            }
        });
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    private void persistDraft() {
        if (editor == null) return;
        if (deleteDraft) {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().clear().apply();
            return;
        }
        SharedPreferences.Editor out = getSharedPreferences(PREFS, MODE_PRIVATE).edit();
        out.putString("text", currentText());
        out.putString("title", docTitle);
        out.putBoolean("editing", editing);
        out.putString("saved", lastSavedText);
        out.putString("uri", currentUri == null ? "" : currentUri.toString());
        out.putBoolean("writable", currentWritable);
        out.apply();
    }

    private void restoreDraft() {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String text = prefs.getString("text", null);
        if (text == null) return;
        String title = prefs.getString("title", "Markdown");
        String saved = prefs.getString("saved", text);
        String uriString = prefs.getString("uri", "");
        Uri uri = uriString == null || uriString.isEmpty() ? null : Uri.parse(uriString);
        boolean writable = prefs.getBoolean("writable", false);
        editing = prefs.getBoolean("editing", false);
        loadDocument(text, title, uri, writable, saved);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_OPEN) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri uri = data.getData();
                boolean writable = false;
                try {
                    int granted = data.getFlags()
                        & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    writable = (granted & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0;
                    int take = Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | (writable ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0);
                    getContentResolver().takePersistableUriPermission(uri, take);
                } catch (Exception e) {
                    try {
                        getContentResolver().takePersistableUriPermission(
                            uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    } catch (Exception ignored) {
                    }
                }
                readUri(uri, true, writable);
            }
            return;
        }
        if (requestCode == REQ_INDEX) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri uri = data.getData();
                try {
                    getContentResolver().takePersistableUriPermission(
                        uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception ignored) {
                }
                getSharedPreferences(INDEX_PREFS, MODE_PRIVATE).edit()
                    .putString("uri", uri.toString()).apply();
                readIndex(uri);
            }
            return;
        }
        if (requestCode == REQ_SAVE_MD) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null
                && pendingMd != null) {
                Uri uri = data.getData();
                try {
                    writeUri(uri, pendingMd);
                    currentUri = uri;
                    currentWritable = true;
                    lastSavedText = pendingMd;
                    String name = displayName(uri);
                    if (name != null && !name.trim().isEmpty()) docTitle = name;
                    updateHeader();
                    try {
                        getContentResolver().takePersistableUriPermission(uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    } catch (Exception ignored) {
                    }
                    toast("已保存");
                } catch (Exception e) {
                    toast("保存失败，没写进去");
                }
            }
            pendingMd = null;
            return;
        }
        if (requestCode == REQ_SAVE_HTML) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null
                && pendingHtml != null) {
                Uri uri = data.getData();
                try {
                    writeUri(uri, pendingHtml);
                    toast("已导出 HTML");
                } catch (Exception e) {
                    toast("导出失败，没写进去");
                }
            }
            pendingHtml = null;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String action = intent == null ? null : intent.getAction();
        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_VIEW.equals(action)) {
            confirmDiscard(new Runnable() {
                @Override
                public void run() {
                    handleIntent(intent);
                }
            });
        } else {
            handleIntent(intent);
        }
    }

    @Override
    public void onBackPressed() {
        if (!isDirty()) {
            super.onBackPressed();
            return;
        }
        new AlertDialog.Builder(this)
            .setMessage("还有没保存的修改，确定退出？")
            .setPositiveButton("放弃并退出", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    deleteDraft = true;
                    finish();
                }
            })
            .setNegativeButton("继续编辑", null)
            .show();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        boolean night = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
        if (night != dark) {
            recreate();
            return;
        }
        if (web != null) {
            web.getSettings().setTextZoom(Math.round(newConfig.fontScale * 100f));
        }
        applyTheme();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("markdown", currentText());
        out.putString("title", docTitle);
        out.putBoolean("editing", editing);
        out.putString("saved", lastSavedText);
        out.putString("uri", currentUri == null ? "" : currentUri.toString());
        out.putBoolean("writable", currentWritable);
    }

    private void restoreState(Bundle saved) {
        setEditorText(normalize(saved.getString("markdown", SAMPLE)));
        docTitle = saved.getString("title", "示例");
        editing = saved.getBoolean("editing", false);
        lastSavedText = saved.getString("saved", currentText());
        String uriString = saved.getString("uri", "");
        currentUri = uriString == null || uriString.isEmpty() ? null : Uri.parse(uriString);
        currentWritable = saved.getBoolean("writable", false);
        applyMode();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
        persistDraft();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.removeJavascriptInterface("MdHost");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private class Host {
        @JavascriptInterface
        public String currentMarkdown() {
            return markdown == null ? "" : markdown;
        }

        @JavascriptInterface
        public String currentTitle() {
            return docTitle == null ? "" : docTitle;
        }

        @JavascriptInterface
        public void copyText(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    ClipboardManager clipboard =
                        (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (clipboard == null) return;
                    clipboard.setPrimaryClip(ClipData.newPlainText("Markdown", text == null ? "" : text));
                }
            });
        }
    }
}
