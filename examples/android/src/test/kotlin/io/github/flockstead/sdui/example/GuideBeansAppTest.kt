package io.github.flockstead.sdui.example

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 利用ガイドの「2 画面の小さなアプリ」（`docs/guide/small-app.md`）のコードが、そのまま動くこと。iOS は `GuideBeansAppTests`。 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h800dp-port-mdpi")
class GuideBeansAppTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun opensTheDetailAndComesBack() {
        rule.setContent { GuideBeansApp() }
        rule.waitUntilAtLeastOneExists(hasText("浅煎りエチオピア"), TIMEOUT_MILLIS)
        rule.onNodeWithText("浅煎りエチオピア").performClick()
        // 詳細の値と、アプリの部品。
        rule.waitUntilAtLeastOneExists(hasText("花のような香りです。"), TIMEOUT_MILLIS)
        rule.waitUntilAtLeastOneExists(hasContentDescription("評価 5 点中 4 点"), TIMEOUT_MILLIS)
        rule.onNodeWithText("一覧に戻る").performClick()
        rule.waitUntilDoesNotExist(hasText("花のような香りです。"), TIMEOUT_MILLIS)
        rule.waitUntilAtLeastOneExists(hasText("深煎りブレンド"), TIMEOUT_MILLIS)
    }

    private companion object {
        const val TIMEOUT_MILLIS = 20_000L
    }
}
