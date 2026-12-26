package app.oneatwoo;

import android.content.res.ColorStateList;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.widget.Button;
import android.widget.LinearLayout;

/** Shared controls for setup and connection recovery, available even without a server. */
final class ConnectionUi {
    private ConnectionUi() {}

    static GradientDrawable rounded(int color, int radius) {
        GradientDrawable result = new GradientDrawable();
        result.setColor(color);
        result.setCornerRadius(radius);
        return result;
    }

    static Button addAction(LinearLayout parent, String label, boolean primary, Runnable onClick) {
        float density = parent.getResources().getDisplayMetrics().density;
        Button button = new Button(parent.getContext());
        button.setAllCaps(false);
        button.setText(label);
        button.setTextSize(15);
        button.setTextColor(primary ? 0xff181818 : 0xffeeeeee);
        button.setMinHeight(Math.round(50 * density));
        button.setPadding(Math.round(12 * density), Math.round(10 * density),
                Math.round(12 * density), Math.round(10 * density));
        button.setStateListAnimator(null);
        button.setElevation(0);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x45888888),
                rounded(primary ? 0xffeeeeee : 0xff2b2b2b, Math.round(12 * density)), null));
        button.setOnClickListener(ignored -> onClick.run());
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, -2);
        layout.topMargin = Math.round((primary ? 18 : 10) * density);
        parent.addView(button, layout);
        return button;
    }
}
