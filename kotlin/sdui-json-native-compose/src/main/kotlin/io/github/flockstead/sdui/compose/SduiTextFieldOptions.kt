package io.github.flockstead.sdui.compose

import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import io.github.flockstead.sdui.core.component.SduiAutocapitalize
import io.github.flockstead.sdui.core.component.SduiContentType
import io.github.flockstead.sdui.core.component.SduiKeyboard
import io.github.flockstead.sdui.core.component.SduiSubmitLabel

/** キーボードの確定キーの種類（指定なしは Done）。 */
internal val SduiSubmitLabel?.imeAction: ImeAction
    get() = when (this) {
        null, SduiSubmitLabel.DONE -> ImeAction.Done
        SduiSubmitLabel.NEXT -> ImeAction.Next
        SduiSubmitLabel.SEND -> ImeAction.Send
        SduiSubmitLabel.SEARCH -> ImeAction.Search
        SduiSubmitLabel.GO -> ImeAction.Go
    }

internal val SduiKeyboard.compose: KeyboardType
    get() = when (this) {
        SduiKeyboard.TEXT -> KeyboardType.Text
        SduiKeyboard.EMAIL -> KeyboardType.Email
        SduiKeyboard.NUMBER -> KeyboardType.Number
        SduiKeyboard.DECIMAL -> KeyboardType.Decimal
        SduiKeyboard.PHONE -> KeyboardType.Phone
        SduiKeyboard.URL -> KeyboardType.Uri
    }

/** `secure` のときのキーボード。数字だけのもの（暗証番号）は数字のまま伏せる。 */
internal val SduiKeyboard.secure: KeyboardType
    get() = when (this) {
        SduiKeyboard.NUMBER, SduiKeyboard.DECIMAL -> KeyboardType.NumberPassword
        else -> KeyboardType.Password
    }

/** 自動入力の種類（Android の autofill）。 */
internal val SduiContentType.autofill: ContentType
    get() = when (this) {
        SduiContentType.NAME -> ContentType.PersonFullName
        SduiContentType.GIVEN_NAME -> ContentType.PersonFirstName
        SduiContentType.FAMILY_NAME -> ContentType.PersonLastName
        SduiContentType.EMAIL -> ContentType.EmailAddress
        SduiContentType.USERNAME -> ContentType.Username
        SduiContentType.PASSWORD -> ContentType.Password
        SduiContentType.NEW_PASSWORD -> ContentType.NewPassword
        SduiContentType.ONE_TIME_CODE -> ContentType.SmsOtpCode
        SduiContentType.PHONE -> ContentType.PhoneNumber
        SduiContentType.POSTAL_CODE -> ContentType.PostalCode
        SduiContentType.ADDRESS_LINE1 -> ContentType.AddressStreet
        SduiContentType.ADDRESS_LINE2 -> ContentType.AddressAuxiliaryDetails
        SduiContentType.CITY -> ContentType.AddressLocality
        SduiContentType.REGION -> ContentType.AddressRegion
        SduiContentType.COUNTRY -> ContentType.AddressCountry
        SduiContentType.CREDIT_CARD_NUMBER -> ContentType.CreditCardNumber
    }

/** 自動の大文字化を Compose の `KeyboardCapitalization` に写す。 */
internal val SduiAutocapitalize.compose: KeyboardCapitalization
    get() = when (this) {
        SduiAutocapitalize.NONE -> KeyboardCapitalization.None
        SduiAutocapitalize.WORDS -> KeyboardCapitalization.Words
        SduiAutocapitalize.SENTENCES -> KeyboardCapitalization.Sentences
        SduiAutocapitalize.CHARACTERS -> KeyboardCapitalization.Characters
    }
