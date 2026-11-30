import os
from openai import OpenAI
from dotenv import load_dotenv

load_dotenv()

client = OpenAI(
    base_url=os.getenv("azure_endpoint") or "",
    api_key=os.getenv("azure_api_key") or "",
)


def get_completion_from_messages(system_message: str, user_message: str, stream: bool = False, temperature: float = 0, max_tokens: int = 4096) -> str:
    """
    Function to get a completion response based on the chat history and current user message.
    """
    # Add system message at the beginning
    messages = [{'role': 'system', 'content': system_message}]
    
    # Add the current user message to the history
    messages.append({'role': 'user', 'content': user_message})
    
    # Call Azure GPT-4 with the constructed messages
    response = client.chat.completions.create(
        model=os.getenv("azure_openai_model") or "",
        messages=messages,
        temperature=temperature,
        max_completion_tokens=max_tokens,
        stream=stream
    )
    
    # Extract and return the bot's response
    bot_response = response.choices[0].message.content or ""
    
    return bot_response


if __name__ == "__main__":
    system_message = "You are a helpful assistant"
    user_message = "Hello, how are you?"
    print(get_completion_from_messages(system_message, user_message))

    # Example: Add more interactions and see the model "remembering"
    user_message = "What's the weather like today?"
    print(get_completion_from_messages(system_message, user_message))

    user_message = "Tell me a joke!"
    print(get_completion_from_messages(system_message, user_message))
