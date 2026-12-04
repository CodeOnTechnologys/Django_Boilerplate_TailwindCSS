from django import forms
from django.contrib.auth.password_validation import validate_password

from customauth.models import User

INPUT_CLASSES = (
    'mt-1 w-full px-4 py-2 rounded-md bg-white border border-gray-300 '
    'focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 '
    'text-gray-900 placeholder-gray-400'
)


class RegisterForm(forms.Form):
    """ Custom registration form """
    name = forms.CharField(
        label="Name",
        max_length=255,
        widget=forms.TextInput(attrs={
            'class': INPUT_CLASSES,
            'name': 'name',
            'placeholder': 'Name',
            'autofocus': True,
        })
    )
    email = forms.EmailField(
        label="Email",
        max_length=255,
        widget=forms.EmailInput(attrs={
            'class': INPUT_CLASSES,
            'name': 'email',
            'placeholder': 'you@example.com',
        })
    )
    password = forms.CharField(
        label="Password",
        max_length=30,
        widget=forms.PasswordInput(attrs={
            'class': INPUT_CLASSES,
            'name': 'password',
            'placeholder': '**********',
        })
    )
    confirm_password = forms.CharField(
        label="Confirm Password",
        max_length=30,
        widget=forms.PasswordInput(attrs={
            'class': INPUT_CLASSES,
            'name': 'confirm_password',
            'placeholder': '**********',
        })
    )

    def clean_email(self):
        email = self.cleaned_data['email'].strip().lower()
        if User.objects.filter(email__iexact=email).exists():
            raise forms.ValidationError("An account with this email already exists.")
        return email

    def clean_password(self):
        password = self.cleaned_data.get('password')
        if password:
            validate_password(password)
        return password

    def clean(self):
        cleaned_data = super().clean()
        password = cleaned_data.get('password')
        confirm_password = cleaned_data.get('confirm_password')
        if password and confirm_password and password != confirm_password:
            self.add_error('confirm_password', "Passwords do not match.")
        return cleaned_data
